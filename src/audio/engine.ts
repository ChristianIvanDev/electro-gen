import * as Tone from 'tone'
import { isAudible } from '../music/generate'
import { chordMidi, degreeToMidi, midiToFreq } from '../music/theory'
import { BARS, STEPS, TRACK_IDS, type Song, type Synth, type TrackId } from '../music/types'
import { encodeWav } from '../music/wav'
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
  /** Ganancia que "bombea" con el bombo (sidechain). */
  duck: Tone.Gain
  widener: Tone.StereoWidener
  kickShaper: WaveShaperNode
  bass: V.MonoVoice | null
  lead: V.MonoVoice | null
  voiceKeys: { bass: string; lead: string }
  openHat: GainNode | null
  held: { bass: boolean; lead: boolean }
  driveKey: string
  nodes: Tone.ToneAudioNode[]
}

function raw(): Raw {
  return Tone.getContext().rawContext as unknown as Raw
}

async function createRig(): Promise<Rig> {
  const ctx = raw()
  const nodes: Tone.ToneAudioNode[] = []
  const keep = <T extends Tone.ToneAudioNode>(n: T) => (nodes.push(n), n)

  const master = keep(new Tone.Gain(Tone.dbToGain(-3)))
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
  master.chain(multiband, glue, limiter, Tone.getDestination())

  const duck = keep(new Tone.Gain(1))
  const widener = keep(new Tone.StereoWidener(0.6))
  duck.chain(widener, master)

  const reverb = keep(new Tone.Reverb({ decay: 3.2, preDelay: 0.02, wet: 1 }))
  await reverb.ready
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
    ch.connect(id === 'bass' || id === 'chords' || id === 'lead' ? duck : master)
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
    duck,
    widener,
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

function syncVoices(rig: Rig, synth: Synth) {
  const bassKey = `${synth.bassSound}/${synth.bassWave}`
  if (rig.voiceKeys.bass !== bassKey) {
    rig.bass?.dispose()
    rig.bass = new V.MonoVoice(rig.ctx, V.bassSpec(synth.bassSound, synth.bassWave))
    rig.bass.output.connect(rig.inputs.bass)
    rig.voiceKeys.bass = bassKey
    rig.held.bass = false
  }
  if (rig.voiceKeys.lead !== synth.leadSound) {
    rig.lead?.dispose()
    rig.lead = new V.MonoVoice(rig.ctx, V.leadSpec(synth.leadSound))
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

  rig.bass?.setParams(s.cutoff, s.resonance, song.bpm, now)
  rig.lead?.setParams(Math.min(16000, s.cutoff * 1.4), Math.min(s.resonance, 10), song.bpm, now)

  const drive = s.drumKit === 'gabber' ? Math.max(0.85, s.kickDrive) : s.drumKit === 'modern' ? Math.max(0.15, s.kickDrive) : s.kickDrive
  const driveKey = drive.toFixed(2)
  if (rig.driveKey !== driveKey) {
    rig.kickShaper.curve = V.driveCurve(drive)
    rig.driveKey = driveKey
  }

  rig.reverbIn.gain.rampTo(s.reverb * 0.9, 0.05)
  rig.delayIn.gain.rampTo(s.delay * 0.8, 0.05)
  rig.delay.delayTime.rampTo((60 / song.bpm) * 0.75, 0.05) // corchea con puntillo
  rig.chorus.wet.value = s.chordSound === 'juno' ? 0.65 : s.chordSound === 'rhodes' ? 0.35 : 0.15
  rig.widener.width.rampTo(s.era === 'modern' ? 0.68 : 0.5, 0.05)

  for (const id of TRACK_IDS) {
    // Mute/solo con el propio fader (los envíos son post-fader, así que también callan).
    const level = isAudible(song, id) ? TRACK_TRIM[id] + song.tracks[id].volume : -90
    if (immediate) rig.channels[id].volume.value = level
    else rig.channels[id].volume.rampTo(level, 0.02)
    rig.reverbSends[id].gain.rampTo(REVERB_SEND[id], 0.05)
    rig.delaySends[id].gain.rampTo(DELAY_SEND[id], 0.05)
  }
}

/** Dispara los sonidos de un paso. `index` va de 0 a BARS*STEPS-1. */
function playStep(rig: Rig, song: Song, index: number, time: number) {
  const bar = Math.floor(index / STEPS) % BARS
  const step = index % STEPS
  const t = song.tracks
  const s = song.synth
  const ctx = rig.ctx
  const sixteenth = 60 / song.bpm / 4
  const chordDegree = song.progression[bar] ?? 0

  const k = t.kick.steps[step]
  if (k.on) {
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

  const c = t.clap.steps[step]
  if (c.on) V.clap(ctx, rig.inputs.clap, rig.noise, time, c.accent ? 1 : 0.78, s.drumKit, s.clapSound)

  const h = t.hats.steps[step]
  if (h.on) {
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

  const p = t.perc.steps[step]
  if (p.on) {
    const side = s.era === 'modern' ? (step % 2 ? 0.4 : -0.3) : 0
    V.percussion(ctx, rig.inputs.perc, rig.noise, time, p.accent ? 1 : 0.7, s.percSound, p.degree, side)
  }

  monoStep(rig, 'bass', song, step, chordDegree, time, sixteenth)
  monoStep(rig, 'lead', song, step, chordDegree, time, sixteenth)

  const ch = t.chords.steps[step]
  if (ch.on) {
    const notes = chordMidi(song.root + OCTAVE.chords, song.scale, chordDegree + ch.degree, song.chordSize)
    V.chord(ctx, rig.inputs.chords, rig.noise, time, notes.map(midiToFreq), sixteenth * s.chordGate, ch.accent ? 0.9 : 0.72, s.chordSound, s.cutoff, s.resonance)
  }
}

/** Bajo y lead monofónicos con slides: un paso ligado mantiene la nota y desliza a la siguiente. */
function monoStep(rig: Rig, id: 'bass' | 'lead', song: Song, step: number, chordDegree: number, time: number, sixteenth: number) {
  const voice = rig[id]
  if (!voice) return
  const st = song.tracks[id].steps[step]
  if (!st.on) {
    if (rig.held[id]) {
      voice.noteOff(time)
      rig.held[id] = false
    }
    return
  }
  const freq = midiToFreq(degreeToMidi(song.root + OCTAVE[id], song.scale, chordDegree + st.degree))
  voice.noteOn(time, freq, st.accent ? 0.95 : 0.72, st.accent, rig.held[id])
  if (st.slide) {
    rig.held[id] = true
  } else {
    voice.noteOff(time + sixteenth * voice.spec.gate)
    rig.held[id] = false
  }
}

function silenceVoices(rig: Rig) {
  const now = rig.ctx.currentTime
  rig.bass?.silence(now)
  rig.lead?.silence(now)
  rig.held = { bass: false, lead: false }
}

function createSequence(rig: Rig, getSong: () => Song, onStep?: (index: number) => void) {
  const indices = Array.from({ length: BARS * STEPS }, (_, i) => i)
  const seq = new Tone.Sequence(
    (time, index) => {
      playStep(rig, getSong(), index, time)
      if (onStep) Tone.getDraw().schedule(() => onStep(index), time)
    },
    indices,
    '16n',
  )
  seq.loop = true
  return seq
}

export type TransportState = 'stopped' | 'playing' | 'paused'

/** Motor en vivo: un único rig y una secuencia que lee siempre el estado más reciente. */
export class AudioEngine {
  private rig: Rig | null = null
  private rigPromise: Promise<Rig> | null = null
  private seq: Tone.Sequence | null = null
  private song: Song
  private onStep: (index: number) => void
  /** Sube con cada stop/pausa: un play que aún esperaba al motor no arranca después. */
  private playToken = 0

  constructor(song: Song, onStep: (index: number) => void) {
    this.song = song
    this.onStep = onStep
  }

  private async ensure() {
    if (this.rig) return this.rig
    if (!this.rigPromise) {
      Tone.getContext().lookAhead = 0.08
      this.rigPromise = createRig().then((rig) => {
        this.rig = rig
        applySong(rig, this.song, Tone.getTransport(), true)
        this.seq = createSequence(rig, () => this.song, this.onStep)
        this.seq.start(0)
        return rig
      })
    }
    return this.rigPromise
  }

  /** Cambios en vivo: tempo, filtro y mezcla al instante; los pasos en el siguiente golpe. */
  update(song: Song) {
    this.song = song
    if (this.rig) applySong(this.rig, song, Tone.getTransport())
  }

  /** Debe llamarse desde un gesto del usuario (clic) para cumplir la política de autoplay. */
  async play() {
    const token = ++this.playToken
    await Tone.start()
    await this.ensure()
    if (token !== this.playToken) return
    const transport = Tone.getTransport()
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
    if (this.rig) silenceVoices(this.rig)
  }

  dispose() {
    this.stop()
    this.seq?.dispose()
    this.rig?.bass?.dispose()
    this.rig?.lead?.dispose()
    this.rig?.nodes.forEach((n) => n.dispose())
    this.rig = null
    this.rigPromise = null
    this.seq = null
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
  const duration = secondsPerBar * BARS * loops + 2.5
  const result = await Tone.Offline(async () => {
    const transport = Tone.getTransport()
    const rig = await createRig()
    applySong(rig, song, transport, true)
    const seq = createSequence(rig, () => song)
    seq.loop = loops
    seq.start(0)
    transport.start(0)
  }, duration, 2)
  const audio = result.get()
  if (!audio) throw new Error('No se pudo renderizar el audio.')
  return audio
}
