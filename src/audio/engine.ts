import * as Tone from 'tone'
import { RENDER_SR, songRenderFrames } from './frames'
import { mixTrimDb } from './mixTrim'
import { arrangementBars, fillSteps, sectionAt, sectionStarts, variationPatterns, type Arrangement, type Section, type SectionPosition } from '../music/arrange'
import { isAudible } from '../music/generate'
import { chordMidi, degreeToMidi, midiToFreq } from '../music/theory'
import { BARS, STEPS, TRACK_IDS, type Song, type Step, type Synth, type TrackId } from '../music/types'
import { encodeWav, interleave16, wavHeader } from '../music/wav'
import { loadSamples } from './samples'
import * as V from './voices'

/** Cuánto manda cada canal a la reverb y al delay (multiplicado por el envío global). */
const REVERB_SEND: Record<TrackId, number> = { kick: 0, clap: 0.55, hats: 0.12, perc: 0.4, bass: 0.03, chords: 1, lead: 0.85 }
const DELAY_SEND: Record<TrackId, number> = { kick: 0, clap: 0.15, hats: 0.05, perc: 0.45, bass: 0, chords: 0.7, lead: 1 }
/** Nivel base de cada canal (dB) antes del fader del usuario. */
const TRACK_TRIM: Record<TrackId, number> = { kick: 0, clap: 3, hats: -5, perc: -4, bass: -1, chords: -6, lead: -6 }

const OCTAVE = { bass: -12, chords: 12, lead: 24 }

type Raw = V.Ctx

/** Instrumentos y mezcla. Se crea en el contexto activo de Tone (en vivo u offline). */
interface Rig {
  ctx: Raw
  noise: AudioBuffer
  /** Entradas nativas de cada canal. */
  inputs: Record<TrackId, GainNode>
  channels: Record<TrackId, Tone.Channel>
  reverbSends: Record<TrackId, Tone.Gain>
  delaySends: Record<TrackId, Tone.Gain>
  reverbIn: Tone.Gain
  delayIn: Tone.Gain
  delay: Tone.FeedbackDelay
  chorus: Tone.Chorus
  /** Filtro DJ de actuación en vivo (paso bajo / paso alto) antes de la compresión. */
  /** Suma de todos los canales antes del maestro (lleva el ajuste de nivel por género). */
  master: Tone.Gain
  djLow: Tone.Filter
  djHigh: Tone.Filter
  ceiling: Tone.WaveShaper
  /** Ganancia que "bombea" con el bombo (sidechain). */
  duck: Tone.Gain
  widener: Tone.StereoWidener
  /** Filtro paso bajo de bajo y sintes para las subidas y salidas del arreglo. */
  sweep: Tone.Filter
  /** Bus de efectos de transición (riser), con su envío a la reverb. */
  fxIn: GainNode
  riser: { src: AudioBufferSourceNode; gain: GainNode } | null
  kickShaper: WaveShaperNode
  bass: V.BassVoice | null
  lead: V.LeadVoice | null
  voiceKeys: { bass: string; lead: string }
  openHat: GainNode | null
  held: { bass: boolean; lead: boolean }
  driveKey: string
  nodes: Tone.ToneAudioNode[]
}

const SWEEP_OPEN = 20000

/** Reverb de sala: ruido estéreo con caída exponencial que se oscurece con el tiempo. */
function impulseResponse(ctx: Raw, decay: number, preDelay: number): AudioBuffer {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * (decay + preDelay + 0.2))
  const buf = ctx.createBuffer(2, len, sr)
  for (let c = 0; c < 2; c++) {
    const data = buf.getChannelData(c)
    let seed = c ? 987654 : 123457
    let lp = 0
    const start = Math.floor(preDelay * sr)
    for (let i = start; i < len; i++) {
      seed = (seed * 16807) % 2147483647
      const white = (seed / 2147483647) * 2 - 1
      const t = (i - start) / sr
      // El filtro se cierra con el tiempo: la cola pierde brillo como una sala real.
      const k = 0.85 * Math.exp(-t * 1.2) + 0.08
      lp += k * (white - lp)
      data[i] = lp * Math.exp((-6.9 * t) / decay)
    }
  }
  return buf
}

function raw(): Raw {
  return Tone.getContext().rawContext as unknown as Raw
}

/** Curva del techo: identidad hasta KNEE, luego tanh comprimida que nunca pasa de CEIL. */
export function softClip(x: number): number {
  const KNEE = 0.85
  const CEIL = 0.98
  const a = Math.abs(x)
  if (a <= KNEE) return x
  return Math.sign(x) * (KNEE + (CEIL - KNEE) * Math.tanh((a - KNEE) / (CEIL - KNEE)))
}

function createRig(): Rig {
  const ctx = raw()
  const nodes: Tone.ToneAudioNode[] = []
  const keep = <T extends Tone.ToneAudioNode>(n: T) => (nodes.push(n), n)

  const master = keep(new Tone.Gain(Tone.dbToGain(-3)))
  const djLow = keep(new Tone.Filter({ type: 'lowpass', frequency: 20000, Q: 0.7 }))
  const djHigh = keep(new Tone.Filter({ type: 'highpass', frequency: 20, Q: 0.7 }))
  // Compresión multibanda suave (estilo "OTT" ligero) + pegamento + limitador.
  const multiband = keep(
    new Tone.MultibandCompressor({
      lowFrequency: 180,
      highFrequency: 3200,
      low: { threshold: -18, ratio: 3, attack: 0.02, release: 0.2 },
      mid: { threshold: -20, ratio: 2.5, attack: 0.01, release: 0.15 },
      high: { threshold: -24, ratio: 3, attack: 0.005, release: 0.1 },
    }),
  )
  const glue = keep(new Tone.Compressor({ threshold: -14, ratio: 2.5, attack: 0.02, release: 0.15, knee: 8 }))
  const limiter = keep(new Tone.Limiter(-0.8))
  // Techo de seguridad: el limitador de Tone es un compresor rápido y deja pasar picos.
  // Lineal hasta 0.85 y curva suave hasta un tope de 0.98: sin clipping digital en el WAV.
  const ceiling = keep(new Tone.WaveShaper(softClip, 4096))
  master.chain(djLow, djHigh, multiband, glue, limiter, ceiling, Tone.getDestination())

  const duck = keep(new Tone.Gain(1))
  const widener = keep(new Tone.StereoWidener(0.6))
  duck.chain(widener, master)
  const sweep = keep(new Tone.Filter({ type: 'lowpass', frequency: SWEEP_OPEN, Q: 0.9, rolloff: -24 }))
  sweep.connect(duck)

  // Respuesta de impulso fija (misma en vivo y en cada bloque del render): sin saltos entre bloques.
  const reverb = keep(new Tone.Convolver(impulseResponse(ctx, 3.2, 0.02)))
  const reverbIn = keep(new Tone.Gain(0.3))
  const reverbHp = keep(new Tone.Filter({ type: 'highpass', frequency: 280 }))
  reverbIn.chain(reverb, reverbHp, master)

  const delay = keep(new Tone.FeedbackDelay({ delayTime: 0.3, feedback: 0.38, wet: 1 }))
  const delayIn = keep(new Tone.Gain(0.2))
  const delayLp = keep(new Tone.Filter({ type: 'lowpass', frequency: 3800 }))
  const delayHp = keep(new Tone.Filter({ type: 'highpass', frequency: 350 }))
  delayIn.chain(delayHp, delay, delayLp, master)

  const chorus = keep(new Tone.Chorus({ frequency: 0.6, delayTime: 3.5, depth: 0.6, wet: 0.5 }))
  chorus.start()

  const channels = {} as Record<TrackId, Tone.Channel>
  const inputs = {} as Record<TrackId, GainNode>
  const reverbSends = {} as Record<TrackId, Tone.Gain>
  const delaySends = {} as Record<TrackId, Tone.Gain>
  for (const id of TRACK_IDS) {
    const ch = keep(new Tone.Channel({ volume: TRACK_TRIM[id] }))
    // Bajo y sintes pasan por el sidechain; la batería va directa.
    ch.connect(id === 'bass' || id === 'chords' || id === 'lead' ? sweep : master)
    const rs = keep(new Tone.Gain(0))
    const ds = keep(new Tone.Gain(0))
    ch.connect(rs)
    ch.connect(ds)
    rs.connect(reverbIn)
    ds.connect(delayIn)
    const input = ctx.createGain()
    channels[id] = ch
    inputs[id] = input
    reverbSends[id] = rs
    delaySends[id] = ds
  }
  // Los acordes pasan por chorus y un paso alto para dejar sitio al bajo.
  const chordHp = keep(new Tone.Filter({ type: 'highpass', frequency: 140 }))
  chorus.connect(chordHp)
  chordHp.connect(channels.chords)
  for (const id of TRACK_IDS) Tone.connect(inputs[id], id === 'chords' ? chorus : channels[id])

  const kickShaper = ctx.createWaveShaper()
  kickShaper.oversample = '4x'
  kickShaper.connect(inputs.kick)

  const fxIn = ctx.createGain()
  fxIn.gain.value = 0.5
  Tone.connect(fxIn, master)
  const fxSend = ctx.createGain()
  fxSend.gain.value = 0.6
  fxIn.connect(fxSend)
  Tone.connect(fxSend, reverbIn)

  return {
    ctx,
    noise: V.createNoiseBuffer(ctx),
    inputs,
    channels,
    reverbSends,
    delaySends,
    reverbIn,
    delayIn,
    delay,
    chorus,
    master,
    djLow,
    djHigh,
    ceiling,
    duck,
    widener,
    sweep,
    fxIn,
    riser: null,
    kickShaper,
    bass: null,
    lead: null,
    voiceKeys: { bass: '', lead: '' },
    openHat: null,
    held: { bass: false, lead: false },
    driveKey: '',
    nodes,
  }
}

/** Aplica el filtro DJ de actuación (`x` en -1..1: <0 paso bajo, >0 paso alto, 0 transparente). */
function applyPerformFilter(rig: Rig, x: number) {
  const v = Math.max(-1, Math.min(1, x))
  const now = rig.ctx.currentTime
  const tau = 0.025
  if (v < -0.005) {
    const lowFreq = 20000 * Math.pow(120 / 20000, -v)
    rig.djLow.frequency.setTargetAtTime(lowFreq, now, tau)
    rig.djLow.Q.setTargetAtTime(0.7 + -v * 2.5, now, tau)
    rig.djHigh.frequency.setTargetAtTime(20, now, tau)
    rig.djHigh.Q.setTargetAtTime(0.7, now, tau)
  } else if (v > 0.005) {
    const highFreq = 20 * Math.pow(6000 / 20, v)
    rig.djHigh.frequency.setTargetAtTime(highFreq, now, tau)
    rig.djHigh.Q.setTargetAtTime(0.7 + v * 2.5, now, tau)
    rig.djLow.frequency.setTargetAtTime(20000, now, tau)
    rig.djLow.Q.setTargetAtTime(0.7, now, tau)
  } else {
    rig.djLow.frequency.setTargetAtTime(20000, now, tau)
    rig.djLow.Q.setTargetAtTime(0.7, now, tau)
    rig.djHigh.frequency.setTargetAtTime(20, now, tau)
    rig.djHigh.Q.setTargetAtTime(0.7, now, tau)
  }
}

function syncVoices(rig: Rig, synth: Synth) {
  const bassKey = `${synth.bassSound}/${synth.bassWave}`
  if (rig.voiceKeys.bass !== bassKey) {
    rig.bass?.dispose()
    rig.bass =
      synth.bassSound === 'upright'
        ? new V.SampleVoice(rig.ctx, 'upright')
        : new V.MonoVoice(rig.ctx, V.bassSpec(synth.bassSound, synth.bassWave))
    rig.bass.output.connect(rig.inputs.bass)
    rig.voiceKeys.bass = bassKey
    rig.held.bass = false
  }
  if (rig.voiceKeys.lead !== synth.leadSound) {
    rig.lead?.dispose()
    rig.lead =
      synth.leadSound === 'sax' || synth.leadSound === 'marimba'
        ? new V.SampleVoice(rig.ctx, synth.leadSound)
        : new V.MonoVoice(rig.ctx, V.leadSpec(synth.leadSound))
    rig.lead.output.connect(rig.inputs.lead)
    rig.voiceKeys.lead = synth.leadSound
    rig.held.lead = false
  }
}

/** Aplica parámetros continuos de la canción (tempo, swing, filtro, mezcla). Seguro de llamar en cada cambio. */
function applySong(rig: Rig, song: Song, transport: ReturnType<typeof Tone.getTransport>, immediate = false) {
  const s = song.synth
  syncVoices(rig, s)
  transport.bpm.value = song.bpm
  transport.swing = song.swing
  transport.swingSubdivision = '16n'
  const now = rig.ctx.currentTime
  // Nivel parejo entre géneros (-3 dB de margen + ajuste medido por género).
  const trim = Tone.dbToGain(-3 + mixTrimDb(song.genre))
  if (immediate) rig.master.gain.value = trim
  else rig.master.gain.setTargetAtTime(trim, now, 0.05)

  rig.bass?.setParams(s.cutoff, s.resonance, song.bpm, now)
  rig.lead?.setParams(Math.min(16000, s.cutoff * 1.4), Math.min(s.resonance, 10), song.bpm, now)

  const drive = s.drumKit === 'gabber' ? Math.max(0.85, s.kickDrive) : s.drumKit === 'modern' ? Math.max(0.15, s.kickDrive) : s.kickDrive
  const driveKey = drive.toFixed(2)
  if (rig.driveKey !== driveKey) {
    rig.kickShaper.curve = V.driveCurve(drive)
    rig.driveKey = driveKey
  }

  // En un render (immediate) los envíos deben valer lo correcto desde la primera muestra.
  const set = (p: Tone.Param<'gain'> | Tone.Param<'time'> | Tone.Signal<'normalRange'>, v: number) => {
    if (immediate) p.value = v
    else p.rampTo(v, 0.05)
  }
  set(rig.reverbIn.gain, s.reverb * 0.9)
  set(rig.delayIn.gain, s.delay * 0.8)
  set(rig.delay.delayTime, (60 / song.bpm) * 0.75) // corchea con puntillo
  rig.chorus.wet.value = s.chordSound === 'juno' ? 0.65 : s.chordSound === 'rhodes' ? 0.35 : 0.15
  set(rig.widener.width, s.era === 'modern' ? 0.68 : 0.5)

  for (const id of TRACK_IDS) {
    // Mute/solo con el propio fader (los envíos son post-fader, así que también callan).
    const level = isAudible(song, id) ? TRACK_TRIM[id] + song.tracks[id].volume : -90
    if (immediate) rig.channels[id].volume.value = level
    else rig.channels[id].volume.rampTo(level, 0.02)
    set(rig.reverbSends[id].gain, REVERB_SEND[id])
    set(rig.delaySends[id].gain, DELAY_SEND[id])
  }
}


/** Lo que suena en un paso: patrones, capas activas y acorde (modo bucle o sección del arreglo). */
interface Frame {
  step: number
  patterns: Record<TrackId, Step[]>
  /** Canales que suenan; null = todos (modo bucle). */
  layers: Set<TrackId> | null
  chordDegree: number
  /** Sustituye la caja: redoble de subida con su velocidad. */
  roll: { steps: Step[]; vel: number } | null
  /** Sin bombo (último compás antes del drop). */
  kickCut: boolean
  /** Sección y avance (en compases) para los efectos de transición. */
  pos: SectionPosition | null
  barInSection: number
  /** Primer paso de una sección. */
  sectionStart: boolean
}

interface Timeline {
  arr: Arrangement
  starts: SectionPosition[]
  totalSteps: number
}

function makeTimeline(arr: Arrangement): Timeline {
  return { arr, starts: sectionStarts(arr), totalSteps: arrangementBars(arr) * STEPS }
}

function trackSteps(song: Song): Record<TrackId, Step[]> {
  return Object.fromEntries(TRACK_IDS.map((id) => [id, song.tracks[id].steps])) as Record<TrackId, Step[]>
}

function loopFrame(song: Song, index: number): Frame {
  const bar = Math.floor(index / STEPS) % BARS
  return {
    step: index % STEPS,
    patterns: trackSteps(song),
    layers: null,
    chordDegree: song.progression[bar] ?? 0,
    roll: null,
    kickCut: false,
    pos: null,
    barInSection: 0,
    sectionStart: false,
  }
}

const QUARTERS = [0, 4, 8, 12]

function songFrame(song: Song, tl: Timeline, index: number): Frame | null {
  if (index < 0 || index >= tl.totalSteps) return null
  const bar = Math.floor(index / STEPS)
  const step = index % STEPS
  const pos = sectionAt(tl.starts, bar)
  if (!pos) return null
  const sec = pos.section
  const barIn = bar - pos.startBar
  const progress = (barIn + step / STEPS) / sec.bars
  const last = barIn === sec.bars - 1
  const next = tl.starts[pos.index + 1]?.section
  const layers = new Set(sec.layers)
  // Entradas escalonadas: la caja se suma a mitad de la intro; el lead, a mitad del break.
  if (sec.kind === 'intro' && progress >= 0.5) layers.add('clap')
  if (sec.kind === 'break' && progress < 0.5) layers.delete('lead')

  let roll: Frame['roll'] = null
  if (sec.kind === 'build') {
    // Redoble que se acelera: negras, corcheas y semicorcheas, cada vez más fuerte.
    const density = progress < 0.5 ? 4 : progress < 0.75 ? 2 : 1
    const steps = fillSteps().map((s, i) => ({ ...s, on: i % density === 0, accent: QUARTERS.includes(i) }))
    roll = { steps, vel: 0.45 + 0.55 * progress }
  } else if (sec.fill && last && step >= 8) {
    roll = { steps: fillSteps(), vel: 0.6 + (step - 8) * 0.05 }
  }

  return {
    step,
    patterns: variationPatterns(song, sec.variation),
    layers,
    chordDegree: sec.progression[barIn % BARS] ?? 0,
    roll,
    kickCut: last && sec.kind === 'build' && (next?.kind === 'drop' || next === undefined),
    pos,
    barInSection: barIn + step / STEPS,
    sectionStart: barIn === 0 && step === 0,
  }
}

const has = (frame: Frame, id: TrackId) => !frame.layers || frame.layers.has(id)

/** Dispara los sonidos de un paso. */
function playStep(rig: Rig, song: Song, frame: Frame, time: number) {
  const { step, patterns } = frame
  const s = song.synth
  const ctx = rig.ctx
  const sixteenth = 60 / song.bpm / 4

  const k = patterns.kick[step]
  if (k.on && has(frame, 'kick') && !frame.kickCut) {
    V.kick(ctx, rig.kickShaper, rig.noise, time, k.accent ? 1 : 0.88, { kit: s.drumKit, tune: s.kickTune, decay: s.kickDecay })
    if (s.sidechain > 0 && isAudible(song, 'kick')) {
      // Bombeo: baja el volumen de bajo y sintes al golpe y vuelve en ~media negra.
      const g = rig.duck.gain
      g.cancelScheduledValues(time)
      g.setValueAtTime(g.getValueAtTime(time), time)
      g.linearRampToValueAtTime(1 - s.sidechain * 0.85, time + 0.006)
      g.setTargetAtTime(1, time + 0.02, sixteenth * 0.9)
    }
  }

  if (frame.roll) {
    const r = frame.roll.steps[step]
    if (r.on) V.clap(ctx, rig.inputs.clap, rig.noise, time, frame.roll.vel * (r.accent ? 1 : 0.8), s.drumKit, s.clapSound === 'clap' ? 'snare' : s.clapSound)
  } else if (has(frame, 'clap')) {
    const c = patterns.clap[step]
    if (c.on) V.clap(ctx, rig.inputs.clap, rig.noise, time, c.accent ? 1 : 0.78, s.drumKit, s.clapSound)
  }

  const h = patterns.hats[step]
  if (h.on && has(frame, 'hats')) {
    if (rig.openHat) {
      // Choke: un hat nuevo corta al abierto, como en una caja de ritmos.
      rig.openHat.gain.cancelScheduledValues(time)
      rig.openHat.gain.setTargetAtTime(0.0001, time, 0.008)
      rig.openHat = null
    }
    const open = h.degree === 1
    const side = s.drumKit === 'modern' ? (open ? 0.25 : step % 4 === 2 ? 0.15 : -0.12) : 0
    const g = V.hat(ctx, rig.inputs.hats, rig.noise, time, open ? 0.75 : h.accent ? 0.85 : 0.55, s.drumKit, open, side)
    if (open) rig.openHat = g
  }

  const p = patterns.perc[step]
  if (p.on && has(frame, 'perc')) {
    const side = s.era === 'modern' ? (step % 2 ? 0.4 : -0.3) : 0
    V.percussion(ctx, rig.inputs.perc, rig.noise, time, p.accent ? 1 : 0.7, s.percSound, p.degree, side, s.era === 'modern')
  }

  monoStep(rig, 'bass', song, frame, time, sixteenth)
  monoStep(rig, 'lead', song, frame, time, sixteenth)

  const ch = patterns.chords[step]
  if (ch.on && has(frame, 'chords')) {
    const notes = chordMidi(song.root + OCTAVE.chords, song.scale, frame.chordDegree + ch.degree, song.chordSize)
    // En el break los acordes se alargan a pad para dar aire.
    const gate = frame.pos?.section.kind === 'break' ? Math.max(s.chordGate, 8) : s.chordGate
    V.chord(ctx, rig.inputs.chords, rig.noise, time, notes.map(midiToFreq), sixteenth * gate, ch.accent ? 0.9 : 0.72, s.chordSound, s.cutoff, s.resonance)
  }
}

/** Bajo y lead monofónicos con slides: un paso ligado mantiene la nota y desliza a la siguiente. */
function monoStep(rig: Rig, id: 'bass' | 'lead', song: Song, frame: Frame, time: number, sixteenth: number) {
  const voice = rig[id]
  if (!voice) return
  const st = frame.patterns[id][frame.step]
  if (!st.on || !has(frame, id)) {
    if (rig.held[id]) {
      voice.noteOff(time)
      rig.held[id] = false
    }
    return
  }
  const freq = midiToFreq(degreeToMidi(song.root + OCTAVE[id], song.scale, frame.chordDegree + st.degree))
  voice.noteOn(time, freq, st.accent ? 0.95 : 0.72, st.accent, rig.held[id])
  if (st.slide) {
    rig.held[id] = true
  } else {
    voice.noteOff(time + sixteenth * voice.spec.gate)
    rig.held[id] = false
  }
}

const SWEEP = { up: [350, 18000], down: [18000, 450], breakUp: [700, 18000] } as const

/** Interpolación exponencial entre dos frecuencias. */
const expLerp = (a: number, b: number, p: number) => a * Math.pow(b / a, Math.min(1, Math.max(0, p)))

function stopRiser(rig: Rig, time: number) {
  if (!rig.riser) return
  const { src, gain } = rig.riser
  gain.gain.cancelScheduledValues(time)
  gain.gain.setTargetAtTime(0, time, 0.05)
  try {
    src.stop(time + 0.4)
  } catch {
    // ya parado
  }
  rig.riser = null
}

/**
 * Efectos de transición de la sección: barrido del filtro y riser de ruido. Sirve tanto al
 * empezar la sección como al entrar a media sección (seek o bloque de render).
 */
function sectionFx(rig: Rig, song: Song, frame: Frame, time: number) {
  const f = rig.sweep.frequency
  f.cancelScheduledValues(time)
  stopRiser(rig, time)
  const pos = frame.pos
  if (!pos) {
    f.setValueAtTime(SWEEP_OPEN, time)
    return
  }
  const sec = pos.section
  const barSeconds = (60 / song.bpm) * 4
  const p = frame.barInSection / sec.bars
  const remaining = Math.max(0.05, (sec.bars - frame.barInSection) * barSeconds)
  const range = sec.sweep === 'up' ? (sec.kind === 'break' ? SWEEP.breakUp : SWEEP.up) : sec.sweep === 'down' ? SWEEP.down : null
  if (!range) {
    f.setValueAtTime(SWEEP_OPEN, time)
  } else {
    f.setValueAtTime(expLerp(range[0], range[1], p), time)
    f.exponentialRampToValueAtTime(range[1], time + remaining)
  }

  if (sec.kind === 'build') {
    // Riser: ruido filtrado que sube de tono y volumen hasta el drop.
    const ctx = rig.ctx
    const src = ctx.createBufferSource()
    src.buffer = rig.noise
    src.loop = true
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2.5
    bp.frequency.setValueAtTime(expLerp(300, 9000, p), time)
    bp.frequency.exponentialRampToValueAtTime(9000, time + remaining)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(expLerp(0.01, 0.5, p), time)
    gain.gain.exponentialRampToValueAtTime(0.5, time + remaining)
    gain.gain.setTargetAtTime(0, time + remaining, 0.03)
    src.connect(bp).connect(gain).connect(rig.fxIn)
    src.start(time)
    src.stop(time + remaining + 0.3)
    rig.riser = { src, gain }
  }

  // Golpe de platillo al entrar en un drop tras una subida.
  if (frame.sectionStart && (sec.kind === 'drop' || sec.kind === 'groove') && pos.index > 0) {
    if (!V.crash(rig.ctx, rig.inputs.hats, time, 1)) V.hat(rig.ctx, rig.inputs.hats, rig.noise, time, 1, song.synth.drumKit, true, 0)
  }
}

function silenceVoices(rig: Rig) {
  const now = rig.ctx.currentTime
  rig.bass?.silence(now)
  rig.lead?.silence(now)
  rig.held = { bass: false, lead: false }
  stopRiser(rig, now)
}

/** Paso global (semicorchea) del transporte en `time`, tolerante al swing. */
function stepAt(transport: ReturnType<typeof Tone.getTransport>, time: number): number {
  return Math.floor(transport.getTicksAtTime(time) / (transport.PPQ / 4) + 0.3)
}

export type TransportState = 'stopped' | 'playing' | 'paused'

/** Motor en vivo: un único rig y un bucle que lee siempre el estado más reciente. */
export class AudioEngine {
  private rig: Rig | null = null
  private rigPromise: Promise<Rig> | null = null
  private loop: Tone.Loop | null = null
  private song: Song
  private timeline: Timeline | null = null
  private onStep: (index: number) => void
  /** Se llama al terminar la canción completa. */
  private onEnd: (() => void) | null = null
  /** Sube con cada stop/pausa: un play que aún esperaba al motor no arranca después. */
  private playToken = 0
  /** Recalcular filtro y riser en el próximo paso (tras play o seek). */
  private resyncFx = true
  /** Fin de canción ya programado (evita repetir el stop si entra otro paso). */
  private ending = false
  /** Desplazamiento de pasos en vivo para saltos encolados sin romper Tone.Loop. */
  private stepOffset = 0
  private queuedSection: number | null = null
  private queueQuantize: 'bar' | 'phrase' = 'bar'
  private onQueueChange: ((index: number | null) => void) | null = null
  private performFilter = 0
  private rec: {
    recorder: MediaRecorder
    dest: MediaStreamAudioDestinationNode
    chunks: BlobPart[]
    mimeType: string
  } | null = null

  constructor(song: Song, onStep: (index: number) => void) {
    this.song = song
    this.onStep = onStep
  }

  private async ensure() {
    if (this.rig) return this.rig
    if (!this.rigPromise) {
      Tone.getContext().lookAhead = 0.08
      // Las grabaciones se cargan antes del primer golpe; si fallan, todo sigue sintetizado.
      this.rigPromise = loadSamples().then(() => {
        const rig = createRig()
        this.rig = rig
        applySong(rig, this.song, Tone.getTransport(), true)
        if (this.performFilter !== 0) applyPerformFilter(rig, this.performFilter)
        this.loop = new Tone.Loop((time) => this.tick(rig, time), '16n').start(0)
        return rig
      })
    }
    return this.rigPromise
  }

  private tick(rig: Rig, time: number) {
    const transport = Tone.getTransport()
    const rawIndex = stepAt(transport, time)
    if (this.timeline && this.queuedSection !== null) {
      const curIndex = rawIndex + this.stepOffset
      const stepInBar = ((curIndex % STEPS) + STEPS) % STEPS
      const curBar = Math.floor(curIndex / STEPS)
      if (stepInBar === 0 && (this.queueQuantize === 'bar' || curBar % 4 === 0)) {
        const target = this.timeline.starts[this.queuedSection]
        this.queuedSection = null
        if (target) {
          this.stepOffset = target.startBar * STEPS - rawIndex
          this.resyncFx = true
          this.ending = false
        }
        Tone.getDraw().schedule(() => this.onQueueChange?.(this.queuedSection), time)
      }
    }
    const index = rawIndex + this.stepOffset
    const song = this.song
    let frame: Frame | null
    if (this.timeline) {
      frame = songFrame(song, this.timeline, index)
      if (!frame) {
        if (this.ending) return
        this.ending = true
        Tone.getDraw().schedule(() => {
          this.stop()
          this.onEnd?.()
        }, time)
        return
      }
    } else {
      frame = loopFrame(song, index)
    }
    if (this.resyncFx || frame.sectionStart) {
      sectionFx(rig, song, frame, time)
      this.resyncFx = false
    }
    playStep(rig, song, frame, time)
    // Un paso que llega a pintarse después de un stop/pausa no debe mover el cabezal.
    Tone.getDraw().schedule(() => {
      if (Tone.getTransport().state === 'started') this.onStep(index)
    }, time)
  }

  /** Cambios en vivo: tempo, filtro y mezcla al instante; los pasos en el siguiente golpe. */
  update(song: Song) {
    this.song = song
    if (this.rig) applySong(this.rig, song, Tone.getTransport())
  }

  setOnEnd(fn: (() => void) | null) {
    this.onEnd = fn
  }

  setOnQueueChange(fn: ((index: number | null) => void) | null) {
    this.onQueueChange = fn
  }

  /** Activa el modo canción completa (arreglo) o vuelve al bucle (null). */
  setArrangement(arr: Arrangement | null) {
    this.timeline = arr ? makeTimeline(arr) : null
    if (!this.timeline) {
      this.queuedSection = null
      this.stepOffset = 0
      this.onQueueChange?.(null)
    } else if (this.queuedSection !== null && this.queuedSection >= this.timeline.starts.length) {
      this.queuedSection = null
      this.onQueueChange?.(null)
    }
    this.resyncFx = true
  }

  /** Encola el salto a la sección `index` al terminar el compás actual o frase de 4 compases. */
  queueSection(index: number, quantize: 'bar' | 'phrase' = 'bar') {
    if (!this.timeline || index < 0 || index >= this.timeline.starts.length) return
    const transport = Tone.getTransport()
    if (transport.state !== 'started') {
      const startBar = this.timeline.starts[index].startBar
      this.seek(startBar)
      this.onStep(startBar * STEPS)
      return
    }
    this.queuedSection = index
    this.queueQuantize = quantize
    this.onQueueChange?.(index)
  }

  cancelQueue() {
    this.queuedSection = null
    this.onQueueChange?.(null)
  }

  /** Filtro DJ en el bus maestro: `x` en [-1, 1] (<0 paso bajo, >0 paso alto, 0 transparente). */
  setPerformFilter(x: number) {
    this.performFilter = Math.max(-1, Math.min(1, x))
    if (this.rig) applyPerformFilter(this.rig, this.performFilter)
  }

  /** Inicia grabación en vivo de la salida maestra usando MediaRecorder. */
  async startRecording(): Promise<void> {
    if (this.rec) return
    await Tone.start()
    const rig = await this.ensure()
    const ctx = rig.ctx as AudioContext
    if (typeof MediaRecorder === 'undefined' || typeof ctx.createMediaStreamDestination !== 'function') {
      throw new Error('Tu navegador no soporta grabación de audio en vivo.')
    }
    const dest = ctx.createMediaStreamDestination()
    Tone.connect(rig.ceiling, dest)
    const mimeType =
      ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    const recorder = mimeType ? new MediaRecorder(dest.stream, { mimeType }) : new MediaRecorder(dest.stream)
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data)
    }
    recorder.start(250)
    this.rec = { recorder, dest, chunks, mimeType: recorder.mimeType || mimeType || 'audio/webm' }
  }

  /** Detiene la grabación en vivo y devuelve el Blob listo para descargar. */
  stopRecording(): Promise<Blob> {
    const active = this.rec
    if (!active) return Promise.reject(new Error('No hay grabación activa.'))
    this.rec = null
    const { recorder, dest, chunks, mimeType } = active
    const cleanup = () => {
      if (this.rig) {
        try {
          Tone.disconnect(this.rig.ceiling, dest)
        } catch {
          // ya desconectado
        }
      }
      dest.stream.getTracks().forEach((tr) => tr.stop())
    }
    if (recorder.state === 'inactive') {
      cleanup()
      return Promise.resolve(new Blob(chunks, { type: mimeType }))
    }
    return new Promise((resolve, reject) => {
      recorder.onstop = () => {
        cleanup()
        resolve(new Blob(chunks, { type: mimeType }))
      }
      recorder.onerror = () => {
        cleanup()
        reject(new Error('Error al finalizar la grabación.'))
      }
      recorder.stop()
    })
  }

  /** Salta a un compás de la canción (o del bucle). */
  seek(bar: number) {
    const transport = Tone.getTransport()
    transport.ticks = Math.max(0, Math.round(bar)) * transport.PPQ * 4
    this.stepOffset = 0
    this.queuedSection = null
    this.onQueueChange?.(null)
    if (this.rig) silenceVoices(this.rig)
    this.resyncFx = true
    this.ending = false
  }

  /** Reajusta la posición del transporte proporcionalmente cuando cambia el total de compases (p. ej. al mover BPM). */
  rescale(oldBars: number, newBars: number) {
    if (oldBars <= 0 || newBars <= 0 || oldBars === newBars) return
    const transport = Tone.getTransport()
    const logicalTicks = Math.max(0, transport.ticks + this.stepOffset * (transport.PPQ / 4))
    this.stepOffset = 0
    if (logicalTicks <= 0) return
    const oldTotal = oldBars * transport.PPQ * 4
    const newTotal = newBars * transport.PPQ * 4
    // Ajustado a la semicorchea más cercana para que el siguiente paso caiga en la rejilla.
    const sixteenthTicks = transport.PPQ / 4
    const scaled = Math.round(((logicalTicks / oldTotal) * newTotal) / sixteenthTicks) * sixteenthTicks
    transport.ticks = Math.min(Math.max(0, newTotal - 1), Math.max(0, scaled))
    if (this.rig) silenceVoices(this.rig)
    this.resyncFx = true
    this.ending = false
  }

  /** Debe llamarse desde un gesto del usuario (clic) para cumplir la política de autoplay. */
  async play() {
    const token = ++this.playToken
    await Tone.start()
    await this.ensure()
    if (token !== this.playToken) return
    const transport = Tone.getTransport()
    this.resyncFx = true
    this.ending = false
    if (transport.state !== 'started') transport.start('+0.06')
  }

  pause() {
    this.playToken++
    const transport = Tone.getTransport()
    if (transport.state === 'started') transport.pause()
    if (this.rig) silenceVoices(this.rig)
  }

  stop() {
    this.playToken++
    const transport = Tone.getTransport()
    transport.stop()
    transport.position = 0
    this.stepOffset = 0
    this.queuedSection = null
    this.onQueueChange?.(null)
    if (this.rig) silenceVoices(this.rig)
    this.resyncFx = true
  }

  dispose() {
    if (this.rec) void this.stopRecording().catch(() => {})
    this.stop()
    this.loop?.dispose()
    this.rig?.bass?.dispose()
    this.rig?.lead?.dispose()
    this.rig?.nodes.forEach((n) => n.dispose())
    this.rig = null
    this.rigPromise = null
    this.loop = null
  }
}

/** Renderiza `loops` vueltas del patrón a WAV estéreo con el mismo motor de sonido. */
export async function renderWav(song: Song, loops = 2): Promise<Blob> {
  const buffer = await renderBuffer(song, loops)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  return new Blob([encodeWav(channels, buffer.sampleRate)], { type: 'audio/wav' })
}

export async function renderBuffer(song: Song, loops = 2): Promise<AudioBuffer> {
  const secondsPerBar = (60 / song.bpm) * 4
  const sr = RENDER_SR
  const frames = Math.round((secondsPerBar * BARS * loops + 2.5) * sr)
  return renderSteps(song, frames, sr, 0, BARS * STEPS * loops, (rig, index, time) => playStep(rig, song, loopFrame(song, index), time))
}

/** Momento (s) del paso `index` contando desde `first`, con el mismo swing que el transporte de Tone. */
function stepTime(song: Song, index: number, first: number): number {
  const sixteenth = 60 / song.bpm / 4
  return (index - first) * sixteenth + (index % 2 === 1 ? song.swing * sixteenth * (2 / 3) : 0)
}

/**
 * Render offline programando los pasos poco a poco (suspend/resume) en lugar de crear todas
 * las notas antes de empezar: con miles de nodos vivos el render se vuelve cuadrático.
 */
async function renderSteps(
  song: Song,
  frames: number,
  sr: number,
  firstIndex: number,
  endIndex: number,
  play: (rig: Rig, index: number, time: number) => void,
  signal?: AbortSignal,
): Promise<AudioBuffer> {
  await loadSamples()
  // Contexto nativo: el de standardized-audio-context no implementa suspend(tiempo).
  const ctx = new OfflineAudioContext(2, frames, sr)
  const offline = new Tone.OfflineContext(ctx)
  // El rig se crea de forma síncrona y el contexto global se restaura enseguida, sin ningún
  // await en medio: así los renders en paralelo nunca dejan a Tone apuntando a un contexto offline.
  const original = Tone.getContext()
  let rig: Rig
  Tone.setContext(offline)
  try {
    rig = createRig()
    applySong(rig, song, Tone.getTransport(), true)
  } finally {
    Tone.setContext(original)
  }
  // Tiempo absoluto del bloque en la canción: la aleatoriedad de las voces depende de él,
  // así un golpe suena idéntico en los dos bloques que se funden.
  const base = stepTime(song, firstIndex, 0)
  try {
    const WINDOW = 0.5
    let next = firstIndex
    const scheduleUntil = (t: number) => {
      if (signal?.aborted) return
      V.setClockOffset(base)
      while (next < endIndex) {
        const time = stepTime(song, next, firstIndex)
        if (time >= t) break
        play(rig, next, Math.max(0, time))
        next++
      }
      V.setClockOffset(0)
    }
    scheduleUntil(WINDOW * 2)
    const duration = frames / sr
    for (let t = WINDOW; t < duration - WINDOW; t += WINDOW) {
      const at = t
      void ctx.suspend(at).then(() => {
        scheduleUntil(at + WINDOW * 2)
        void ctx.resume()
      })
    }
    return await ctx.startRendering()
  } finally {
    offline.dispose()
  }
}

export interface SongRenderOptions {
  /** Recibe cada trozo del WAV en orden (cabecera primero). */
  write: (chunk: ArrayBuffer | Int16Array<ArrayBuffer>) => void | Promise<void>
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  sampleRate?: number
}

const CHUNK_BARS = 8
const PREROLL_BARS = 2
const XFADE_SECONDS = 0.03

export { songRenderFrames }

/**
 * Renderiza la canción completa por bloques de compases para no agotar la memoria
 * (una hora son ~600 MB de WAV). Cada bloque arranca un poco antes (pre-roll) para que
 * reverb, delay y bajo lleguen "calientes", y los bordes se funden con un crossfade corto.
 */
export async function renderSongWav(song: Song, arr: Arrangement, opts: SongRenderOptions): Promise<void> {
  const sr = opts.sampleRate ?? RENDER_SR
  const tl = makeTimeline(arr)
  const totalBars = arrangementBars(arr)
  const barSec = (60 / song.bpm) * 4
  const totalFrames = songRenderFrames(song, arr, sr)
  const xf = Math.round(XFADE_SECONDS * sr)
  await opts.write(wavHeader(totalFrames, 2, sr))

  interface Chunk {
    ch: Float32Array[]
    localStart: number
    localEnd: number
    last: boolean
    b1: number
  }

  const renderChunk = async (b0: number): Promise<Chunk> => {
    const b1 = Math.min(totalBars, b0 + CHUNK_BARS)
    const last = b1 === totalBars
    const rs = Math.max(0, b0 - PREROLL_BARS)
    const absStart = Math.round(b0 * barSec * sr)
    const prerollFrames = Math.round((b0 - rs) * barSec * sr)
    const offsetFrames = absStart - prerollFrames
    const absEnd = last ? totalFrames : Math.round(b1 * barSec * sr)
    const renderFrames = absEnd - offsetFrames + (last ? 0 : xf)
    let first = true
    // Se toca un compás más allá del bloque para que el crossfade tenga material real.
    const buf = await renderSteps(song, renderFrames, sr, rs * STEPS, Math.min(tl.totalSteps, (b1 + 1) * STEPS), (rig, index, time) => {
      const frame = songFrame(song, tl, index)
      if (!frame) return
      if (first || frame.sectionStart) {
        sectionFx(rig, song, frame, time)
        first = false
      }
      playStep(rig, song, frame, time)
    }, opts.signal)
    return { ch: [buf.getChannelData(0), buf.getChannelData(1)], localStart: absStart - offsetFrames, localEnd: absEnd - offsetFrames, last, b1 }
  }

  // Varios bloques a la vez: cada contexto offline renderiza en su propio hilo de audio.
  const starts: number[] = []
  for (let b0 = 0; b0 < totalBars; b0 += CHUNK_BARS) starts.push(b0)
  const parallel = Math.max(1, Math.min(6, Math.floor((navigator.hardwareConcurrency || 2) / 2)))
  const pending = new Map<number, Promise<Chunk>>()
  let launched = 0
  const launch = () => {
    while (launched < starts.length && pending.size < parallel) {
      const i = launched++
      pending.set(i, renderChunk(starts[i]))
    }
  }

  let carry: Float32Array[] | null = null
  for (let i = 0; i < starts.length; i++) {
    if (opts.signal?.aborted) throw new DOMException('Render cancelado', 'AbortError')
    launch()
    const { ch, localStart, localEnd, last, b1 } = await pending.get(i)!
    pending.delete(i)
    launch()
    if (carry) {
      // Funde el final del bloque anterior con el principio de este.
      for (let c = 0; c < 2; c++) {
        for (let k = 0; k < xf && localStart + k < ch[c].length; k++) {
          const w = k / xf
          ch[c][localStart + k] = carry[c][k] * (1 - w) + ch[c][localStart + k] * w
        }
      }
    }
    await opts.write(interleave16(ch, localStart, localEnd))
    carry = last ? null : ch.map((d) => d.slice(localEnd, localEnd + xf))
    opts.onProgress?.(b1 / totalBars)
  }
}

export type { Section }
