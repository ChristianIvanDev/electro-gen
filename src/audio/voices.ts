/**
 * Voces sintetizadas con Web Audio nativo, modeladas a partir de las cajas de
 * ritmos y sintetizadores clásicos (TR-909/808/707, TB-303, Juno, M1, Rhodes).
 * Todo funciona igual en un AudioContext en vivo y en un OfflineAudioContext.
 */
import type { BassSound, ChordSound, ClapSound, DrumKit, LeadSound, PercSound } from '../music/types'
import { nextSample, pitchedSample, sampleAt, type PitchedGroup, type SampleGroup } from './samples'

export type Ctx = BaseAudioContext

const MIN = 0.0001

let clockOffset = 0
/** Desplazamiento (s) del contexto actual dentro de la canción (bloques del render offline). */
export function setClockOffset(seconds: number) {
  clockOffset = seconds
}

/**
 * Aleatorio reproducible en [0, 1) según el momento del golpe en la canción: el mismo golpe
 * renderizado en dos bloques distintos elige la misma muestra y la misma humanización.
 */
export function hitRandom(t: number, salt: number): number {
  let h = (Math.round((t + clockOffset) * 2000) * 2654435761 + salt * 40503) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function createNoiseBuffer(ctx: Ctx): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 2)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  let seed = 22222
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647
    data[i] = (seed / 2147483647) * 2 - 1
  }
  return buf
}

/** Curva de saturación suave (tanh). amount 0 = limpio, 1 = destrozado. */
export function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048
  const curve = new Float32Array(new ArrayBuffer(n * 4))
  const k = 1 + amount * 40
  const norm = Math.tanh(k)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.tanh(k * x) / norm
  }
  return curve
}

function noise(ctx: Ctx, buffer: AudioBuffer, t: number, dur: number) {
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.start(t, hitRandom(t, 1) * 1.5)
  src.stop(t + dur)
  return src
}

function filter(ctx: Ctx, type: BiquadFilterType, freq: number, q = 0.7) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  return f
}

function vca(ctx: Ctx) {
  const g = ctx.createGain()
  g.gain.value = 0
  return g
}

/** Envolvente percusiva: ataque lineal y caída exponencial. */
function perc(param: AudioParam, t: number, peak: number, attack: number, decay: number) {
  param.setValueAtTime(MIN, t)
  param.linearRampToValueAtTime(peak, t + attack)
  param.exponentialRampToValueAtTime(MIN, t + attack + decay)
}

function osc(ctx: Ctx, type: OscillatorType, freq: number, t: number, stop: number, detune = 0) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  o.detune.value = detune
  o.start(t)
  o.stop(stop)
  return o
}

// ---------------------------------------------------------------- Batería

export interface KickParams {
  kit: DrumKit
  tune: number
  decay: number
}

/** Panorama estéreo (-1 izquierda, 1 derecha). */
function pan(ctx: Ctx, value: number) {
  const p = ctx.createStereoPanner()
  p.pan.value = value
  return p
}

interface SampleOpts {
  rate?: number
  side?: number
  /** Corta la muestra con un fundido a partir de este tiempo (s). */
  length?: number
  highpass?: number
  /** Microvariación humana de volumen y afinación. */
  humanize?: boolean
}

/** Reproduce una grabación con volumen, afinación, paneo y corte opcionales. Devuelve su VCA. */
function playBuffer(ctx: Ctx, out: AudioNode, buffer: AudioBuffer, t: number, vel: number, o: SampleOpts = {}): GainNode {
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const jitter = o.humanize ? 1 + (hitRandom(t, 2) - 0.5) * 0.04 : 1
  src.playbackRate.value = (o.rate ?? 1) * jitter
  const g = ctx.createGain()
  const level = vel * (o.humanize ? 0.92 + hitRandom(t, 3) * 0.16 : 1)
  g.gain.setValueAtTime(level, t)
  let node: AudioNode = src
  if (o.highpass) {
    const hp = filter(ctx, 'highpass', o.highpass)
    node.connect(hp)
    node = hp
  }
  node.connect(g)
  const dest = o.side ? pan(ctx, o.side) : null
  if (dest) g.connect(dest).connect(out)
  else g.connect(out)
  const natural = buffer.duration / src.playbackRate.value
  const end = o.length !== undefined ? Math.min(natural, o.length) : natural
  if (o.length !== undefined && o.length < natural) g.gain.setTargetAtTime(MIN, t + o.length, 0.03)
  src.start(t)
  src.stop(t + end + 0.2)
  return g
}

/** Golpe grabado del grupo (round robin). false si las muestras no están cargadas. */
export function sampleHit(ctx: Ctx, out: AudioNode, group: SampleGroup, t: number, vel: number, o: SampleOpts = {}): GainNode | null {
  const buffer = nextSample(group, hitRandom(t, 4 + group.length))
  return buffer ? playBuffer(ctx, out, buffer, t, vel, { humanize: true, ...o }) : null
}

/** Platillo de transición (grabado). */
export function crash(ctx: Ctx, out: AudioNode, t: number, vel: number): boolean {
  return sampleHit(ctx, out, 'crash', t, vel * 0.55, { highpass: 300, side: 0.15 }) !== null
}

/**
 * Bombo moderno por capas: sub limpio con caída larga + "knock" de cuerpo +
 * transitorio brillante. Es como se construyen los bombos de producción actual.
 */
function kickModern(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, p: KickParams) {
  const decay = p.decay * 1.15
  const sub = osc(ctx, 'sine', p.tune * 8, t, t + decay + 0.2)
  sub.frequency.exponentialRampToValueAtTime(p.tune * 2.2, t + 0.01)
  sub.frequency.exponentialRampToValueAtTime(p.tune * 1.02, t + 0.06)
  sub.frequency.linearRampToValueAtTime(p.tune * 0.94, t + decay)
  const subG = vca(ctx)
  subG.gain.setValueAtTime(MIN, t)
  subG.gain.linearRampToValueAtTime(vel, t + 0.001)
  subG.gain.setValueAtTime(vel * 0.95, t + 0.05)
  subG.gain.exponentialRampToValueAtTime(MIN, t + decay)
  sub.connect(subG).connect(out)

  // Knock: cuerpo medio que se oye en altavoces pequeños.
  const knock = osc(ctx, 'triangle', p.tune * 4.2, t, t + 0.08)
  knock.frequency.exponentialRampToValueAtTime(p.tune * 2.4, t + 0.04)
  const knockG = vca(ctx)
  perc(knockG.gain, t, vel * 0.32, 0.0008, 0.045)
  knock.connect(knockG).connect(out)

  // Transitorio: ruido brillante muy corto.
  const n = noise(ctx, noiseBuf, t, 0.02)
  const bp = filter(ctx, 'bandpass', 5200, 0.8)
  const nG = vca(ctx)
  perc(nG.gain, t, vel * 0.5, 0.0005, 0.007)
  n.connect(bp).connect(nG).connect(out)
}

export function kick(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, p: KickParams) {
  if (p.kit === 'modern') return kickModern(ctx, out, noiseBuf, t, vel, p)
  const decay = p.kit === '808' ? p.decay * 2.2 : p.decay
  const o = osc(ctx, 'sine', p.tune * 6, t, t + decay + 0.2)
  const f = o.frequency
  switch (p.kit) {
    case '808':
      f.setValueAtTime(p.tune * 3.2, t)
      f.exponentialRampToValueAtTime(p.tune, t + 0.07)
      break
    case '707':
      f.setValueAtTime(p.tune * 5, t)
      f.exponentialRampToValueAtTime(p.tune * 1.05, t + 0.035)
      break
    case 'gabber':
      f.setValueAtTime(p.tune * 14, t)
      f.exponentialRampToValueAtTime(p.tune * 2.4, t + 0.018)
      f.exponentialRampToValueAtTime(p.tune * 1.08, t + 0.14)
      break
    default: // 909
      f.setValueAtTime(p.tune * 7, t)
      f.exponentialRampToValueAtTime(p.tune * 2, t + 0.012)
      f.exponentialRampToValueAtTime(p.tune, t + 0.085)
  }
  const amp = vca(ctx)
  amp.gain.setValueAtTime(MIN, t)
  amp.gain.linearRampToValueAtTime(vel, t + 0.0015)
  amp.gain.setValueAtTime(vel, t + 0.02)
  amp.gain.exponentialRampToValueAtTime(MIN, t + decay)
  o.connect(amp).connect(out)

  if (p.kit !== '808') {
    // Click del transitorio (el "tick" del 909).
    const n = noise(ctx, noiseBuf, t, 0.02)
    const hp = filter(ctx, 'highpass', p.kit === 'gabber' ? 1200 : 2800)
    const g = vca(ctx)
    perc(g.gain, t, vel * (p.kit === '707' ? 0.5 : 0.32), 0.0008, 0.012)
    n.connect(hp).connect(g).connect(out)
  }
}

export function clap(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, kit: DrumKit, sound: ClapSound) {
  if (sound === 'snare') {
    // Caja moderna: grabación real con un poco de la caja electrónica debajo para el golpe.
    if (kit === 'modern' && sampleHit(ctx, out, 'snare', t, vel * 0.95, { highpass: 120 })) return snare(ctx, out, noiseBuf, t, vel * 0.35, kit)
    return snare(ctx, out, noiseBuf, t, vel, kit)
  }
  if (sound === 'rim') return rim(ctx, out, t, vel)
  if (kit === 'modern') {
    // Palmas reales en estéreo (dos tomas) + la capa sintética para anchura.
    if (sampleHit(ctx, out, 'clap', t, vel * 0.8, { side: -0.2, highpass: 250 })) {
      sampleHit(ctx, out, 'clap', t + 0.006, vel * 0.6, { side: 0.25, highpass: 250 })
      return clapModern(ctx, out, noiseBuf, t, vel * 0.35)
    }
    return clapModern(ctx, out, noiseBuf, t, vel)
  }
  const tail = kit === '808' ? 0.32 : kit === '707' ? 0.16 : 0.22
  const n = noise(ctx, noiseBuf, t, tail + 0.1)
  const bp = filter(ctx, 'bandpass', kit === '808' ? 1000 : 1200, 1.1)
  const hp = filter(ctx, 'highpass', 650)
  const g = vca(ctx)
  const p = g.gain
  // Tres palmadas rápidas y la cola: así suena un clap analógico.
  p.setValueAtTime(MIN, t)
  for (let i = 0; i < 3; i++) {
    const s = t + i * 0.0105
    p.setValueAtTime(MIN, s)
    p.linearRampToValueAtTime(vel, s + 0.0008)
    p.exponentialRampToValueAtTime(vel * 0.12, s + 0.0095)
  }
  const s = t + 0.0315
  p.setValueAtTime(MIN, s)
  p.linearRampToValueAtTime(vel * 0.85, s + 0.001)
  p.exponentialRampToValueAtTime(MIN, s + tail)
  n.connect(bp).connect(hp).connect(g).connect(out)
}

/** Clap moderno: dos capas abiertas en estéreo con microdesfase y cuerpo. */
function clapModern(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number) {
  for (const [side, offset, freq] of [
    [-0.35, 0, 1500],
    [0.35, 0.004, 1100],
  ] as const) {
    const s0 = t + offset
    const n = noise(ctx, noiseBuf, s0, 0.45)
    const bp = filter(ctx, 'bandpass', freq, 0.9)
    const hp = filter(ctx, 'highpass', 500)
    const g = vca(ctx)
    const pr = g.gain
    pr.setValueAtTime(MIN, s0)
    for (let i = 0; i < 4; i++) {
      const s = s0 + i * 0.009
      pr.setValueAtTime(MIN, s)
      pr.linearRampToValueAtTime(vel * 0.8, s + 0.0007)
      pr.exponentialRampToValueAtTime(vel * 0.1, s + 0.008)
    }
    const tl = s0 + 0.036
    pr.setValueAtTime(MIN, tl)
    pr.linearRampToValueAtTime(vel * 0.75, tl + 0.001)
    pr.exponentialRampToValueAtTime(MIN, tl + 0.26)
    n.connect(bp).connect(hp).connect(g).connect(pan(ctx, side)).connect(out)
  }
  const body = osc(ctx, 'sine', 230, t, t + 0.1)
  body.frequency.exponentialRampToValueAtTime(180, t + 0.04)
  const bg = vca(ctx)
  perc(bg.gain, t, vel * 0.16, 0.001, 0.06)
  body.connect(bg).connect(out)
}

export function snare(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, kit: DrumKit) {
  const is808 = kit === '808'
  const tones = is808 ? [238, 476] : [185, 330]
  for (const [i, fr] of tones.entries()) {
    const o = osc(ctx, is808 ? 'sine' : 'triangle', fr * 1.18, t, t + 0.3)
    o.frequency.exponentialRampToValueAtTime(fr, t + 0.03)
    const g = vca(ctx)
    perc(g.gain, t, vel * (i === 0 ? 0.18 : 0.11), 0.001, is808 ? 0.15 : 0.11)
    o.connect(g).connect(out)
  }
  const n = noise(ctx, noiseBuf, t, 0.35)
  const hp = filter(ctx, 'highpass', is808 ? 2400 : 1300)
  const lp = filter(ctx, 'lowpass', kit === 'gabber' ? 7000 : 10000)
  const g = vca(ctx)
  perc(g.gain, t, vel * 0.24, 0.001, kit === 'gabber' ? 0.28 : is808 ? 0.16 : 0.22)
  n.connect(hp).connect(lp).connect(g).connect(out)
}

export function rim(ctx: Ctx, out: AudioNode, t: number, vel: number) {
  const bp = filter(ctx, 'bandpass', 1900, 3)
  const g = vca(ctx)
  perc(g.gain, t, vel * 1.4, 0.0005, 0.035)
  for (const fr of [1700, 480]) osc(ctx, 'triangle', fr, t, t + 0.06).connect(bp)
  bp.connect(g).connect(out)
}

const HAT_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800]

/** Hats metálicos estilo 808 (seis cuadradas desafinadas) con ruido extra para el 909. */
export function hat(ctx: Ctx, out: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, kit: DrumKit, open: boolean, side = 0): GainNode {
  if (kit === 'modern') {
    // Hi-hat real: cerrado corto o abierto con su cola natural (el motor lo corta si entra otro).
    const real = sampleHit(ctx, out, open ? 'hatOpen' : 'hatClosed', t, vel * (open ? 0.5 : 0.6), { side, highpass: 2500, length: open ? 0.9 : 0.18 })
    if (real) return real
    // Hats modernos: ruido nítido con un toque metálico, abiertos en estéreo.
    const decay = open ? 0.38 : 0.045
    const n = noise(ctx, noiseBuf, t, decay + 0.05)
    const hp = filter(ctx, 'highpass', open ? 7500 : 9000)
    const shelf = ctx.createBiquadFilter()
    shelf.type = 'peaking'
    shelf.frequency.value = 12000
    shelf.gain.value = 5
    const g = vca(ctx)
    perc(g.gain, t, vel * 0.28, 0.0006, decay)
    const metal = ctx.createGain()
    metal.gain.value = 0.06
    for (const fr of HAT_FREQS) osc(ctx, 'square', fr * 1.6, t, t + decay + 0.05).connect(metal)
    metal.connect(hp)
    n.connect(hp).connect(shelf).connect(g).connect(pan(ctx, side)).connect(out)
    return g
  }
  const decay = open ? (kit === '808' ? 0.45 : 0.32) : kit === '808' ? 0.04 : 0.055
  const bp = filter(ctx, 'bandpass', 10000, 0.8)
  const hp = filter(ctx, 'highpass', 7200)
  const g = vca(ctx)
  perc(g.gain, t, vel, 0.0008, decay)
  const metal = ctx.createGain()
  metal.gain.value = kit === '808' ? 0.35 : 0.2
  for (const fr of HAT_FREQS) osc(ctx, 'square', fr * (kit === '808' ? 1 : 1.35), t, t + decay + 0.05).connect(metal)
  metal.connect(bp)
  if (kit !== '808') {
    const n = noise(ctx, noiseBuf, t, decay + 0.05)
    const ng = ctx.createGain()
    ng.gain.value = 0.55
    n.connect(ng).connect(bp)
  }
  bp.connect(hp).connect(g).connect(out)
  return g
}

const PERC_SAMPLE_OPTS: Partial<Record<PercSound, { group: SampleGroup; gain: number; opts: SampleOpts; pitched?: boolean }>> = {
  shaker: { group: 'shaker', gain: 0.55, opts: { side: 0, highpass: 1500 } },
  conga: { group: 'conga', gain: 0.75, opts: { highpass: 80 }, pitched: true },
  tom: { group: 'tom', gain: 0.85, opts: { highpass: 60 }, pitched: true },
  bongo: { group: 'bongo', gain: 0.8, opts: { highpass: 120 }, pitched: true },
  cowbell: { group: 'cowbell', gain: 0.4, opts: { length: 0.3 } },
  tambourine: { group: 'tambourine', gain: 0.45, opts: { highpass: 900, length: 0.45 } },
  rim: { group: 'clave', gain: 0.65, opts: { highpass: 500 } },
  woodblock: { group: 'woodblock', gain: 0.7, opts: { highpass: 350 } },
  triangle: { group: 'triangle', gain: 0.48, opts: { highpass: 1600, length: 0.7 } },
}

export function percussion(ctx: Ctx, dest: AudioNode, noiseBuf: AudioBuffer, t: number, vel: number, sound: PercSound, variant: number, side = 0, real = false) {
  if (real) {
    const cfg = PERC_SAMPLE_OPTS[sound]
    if (cfg) {
      const opts: SampleOpts = { ...cfg.opts, side }
      const hit = cfg.pitched
        ? (() => {
            const b = sampleAt(cfg.group, variant)
            return b ? playBuffer(ctx, dest, b, t, vel * cfg.gain, { humanize: true, ...opts }) : null
          })()
        : sampleHit(ctx, dest, cfg.group, t, vel * cfg.gain, opts)
      if (hit) return
    }
  }
  const out = side ? pan(ctx, side) : dest
  if (side) out.connect(dest)
  switch (sound) {
    case 'tambourine': {
      const n = noise(ctx, noiseBuf, t, 0.25)
      const hp = filter(ctx, 'highpass', 7000)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.5, 0.002, 0.16)
      n.connect(hp).connect(g).connect(out)
      return
    }
    case 'shaker': {
      const n = noise(ctx, noiseBuf, t, 0.12)
      const bp = filter(ctx, 'bandpass', 6500, 1.2)
      const hp = filter(ctx, 'highpass', 4200)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.55, 0.012, 0.055)
      n.connect(bp).connect(hp).connect(g).connect(out)
      return
    }
    case 'conga': {
      const base = [196, 262, 330][((variant % 3) + 3) % 3]
      const o = osc(ctx, 'sine', base * 1.12, t, t + 0.4)
      o.frequency.exponentialRampToValueAtTime(base, t + 0.04)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.8, 0.001, 0.22)
      o.connect(g).connect(out)
      rim(ctx, out, t, vel * 0.12)
      return
    }
    case 'cowbell': {
      const bp = filter(ctx, 'bandpass', 2640, 1.4)
      const g = vca(ctx)
      g.gain.setValueAtTime(MIN, t)
      g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.001)
      g.gain.exponentialRampToValueAtTime(vel * 0.18, t + 0.04)
      g.gain.exponentialRampToValueAtTime(MIN, t + 0.35)
      for (const fr of [540, 800]) osc(ctx, 'square', fr, t, t + 0.4).connect(bp)
      bp.connect(g).connect(out)
      return
    }
    case 'tom': {
      const base = [110, 146, 196][((variant % 3) + 3) % 3]
      const o = osc(ctx, 'sine', base * 1.5, t, t + 0.5)
      o.frequency.exponentialRampToValueAtTime(base, t + 0.08)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.8, 0.001, 0.35)
      o.connect(g).connect(out)
      return
    }
    case 'bongo': {
      const idx = ((variant % 3) + 3) % 3
      const base = [310, 440, 260][idx]
      const o = osc(ctx, 'sine', base * 1.28, t, t + 0.25)
      o.frequency.exponentialRampToValueAtTime(base, t + 0.025)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.78, 0.001, idx === 2 ? 0.045 : 0.12)
      o.connect(g).connect(out)
      return
    }
    case 'woodblock': {
      const base = [820, 960, 1120][((variant % 3) + 3) % 3]
      const bp = filter(ctx, 'bandpass', base, 8)
      const o = osc(ctx, 'triangle', base * 1.15, t, t + 0.1)
      o.frequency.exponentialRampToValueAtTime(base, t + 0.015)
      const g = vca(ctx)
      perc(g.gain, t, vel * 1.1, 0.0006, 0.05)
      o.connect(bp).connect(g).connect(out)
      return
    }
    case 'triangle': {
      const hp = filter(ctx, 'highpass', 1400)
      const g = vca(ctx)
      perc(g.gain, t, vel * 0.42, 0.0008, 0.5)
      for (const fr of [1480, 2240, 3190, 4420]) osc(ctx, 'sine', fr, t, t + 0.65).connect(hp)
      hp.connect(g).connect(out)
      return
    }
    default:
      rim(ctx, out, t, vel * 0.8)
  }
}

// ------------------------------------------------- Voces monofónicas (bajo/lead)

interface OscSpec {
  type: OscillatorType
  ratio: number
  detune: number
  gain: number
}

interface MonoSpec {
  oscs: OscSpec[]
  /** FM: modulador sinusoidal sobre todos los osciladores. */
  fm?: { ratio: number; index: number; decay: number }
  stages: 1 | 2
  cutoffMul: number
  /** Profundidad de la envolvente de filtro, en múltiplos del corte. */
  envMod: number
  filterDecay: number
  resMul: number
  attack: number
  decay: number
  sustain: number
  release: number
  glide: number
  /** LFO de filtro: hercios o, si es negativo, golpes por negra (wobble sincronizado). */
  lfo?: { rate: number; depth: number }
  drive: number
  /** Gate en pasos (cuánto dura una nota sin slide). */
  gate: number
  /** Caída de tono al atacar (hoover). */
  scoop?: number
  level: number
}

const saw = (ratio = 1, detune = 0, gain = 1): OscSpec => ({ type: 'sawtooth', ratio, detune, gain })
const sq = (ratio = 1, detune = 0, gain = 1): OscSpec => ({ type: 'square', ratio, detune, gain })
const sine = (ratio = 1, detune = 0, gain = 1): OscSpec => ({ type: 'sine', ratio, detune, gain })
const tri = (ratio = 1, detune = 0, gain = 1): OscSpec => ({ type: 'triangle', ratio, detune, gain })

const MONO_BASE: Omit<MonoSpec, 'oscs'> = {
  stages: 1,
  cutoffMul: 1,
  envMod: 1,
  filterDecay: 0.2,
  resMul: 0.3,
  attack: 0.004,
  decay: 0.25,
  sustain: 0.6,
  release: 0.06,
  glide: 0.05,
  drive: 0,
  gate: 0.85,
  level: 0.5,
}

export function bassSpec(sound: BassSound, wave: OscillatorType): MonoSpec {
  switch (sound) {
    case 'fm':
      // Bajo FM moderno (house/tech house actual): pegada metálica + sub.
      return { ...MONO_BASE, oscs: [sine(1, 0, 1), sine(0.5, 0, 0.9)], fm: { ratio: 1, index: 2.6, decay: 0.16 }, cutoffMul: 2.2, envMod: 1, filterDecay: 0.15, resMul: 0.2, attack: 0.002, decay: 0.22, sustain: 0.45, release: 0.05, drive: 0.55, gate: 0.8, level: 0.5 }
    case 'growl':
      // Bajo "neuro" con sub separado y saturación fuerte.
      return { ...MONO_BASE, oscs: [saw(1, -9), saw(1, 9), sq(1, 0, 0.5), sine(0.5, 0, 1.3)], stages: 2, cutoffMul: 0.8, envMod: 1.2, filterDecay: 0.3, resMul: 0.7, sustain: 0.9, release: 0.1, lfo: { rate: -1, depth: 1.2 }, drive: 0.85, gate: 2.5, level: 0.34 }
    case 'acid303':
      return { ...MONO_BASE, oscs: [{ type: wave, ratio: 1, detune: 0, gain: 1 }], stages: 2, cutoffMul: 0.55, envMod: 5, filterDecay: 0.2, resMul: 1, attack: 0.003, decay: 0.35, sustain: 0.55, release: 0.02, glide: 0.055, drive: 0.35, gate: 0.55, level: 0.42 }
    case 'reese':
      return { ...MONO_BASE, oscs: [saw(1, -14), saw(1, 14), sine(0.5, 0, 0.7)], stages: 2, cutoffMul: 0.5, envMod: 0.4, filterDecay: 0.5, resMul: 0.25, sustain: 0.9, release: 0.12, lfo: { rate: 0.3, depth: 0.5 }, drive: 0.55, gate: 3, level: 0.38 }
    case 'organ':
      return { ...MONO_BASE, oscs: [sine(1, 0, 1), sine(2, 0, 0.55), sine(3, 0, 0.3), sine(0.5, 0, 0.5)], cutoffMul: 1.4, envMod: 0.6, decay: 0.22, sustain: 0.45, release: 0.05, gate: 0.75, drive: 0.15, level: 0.5 }
    case 'rolling':
      return { ...MONO_BASE, oscs: [saw(1, 0, 1), sq(0.5, 0, 0.35)], stages: 2, cutoffMul: 0.45, envMod: 3.2, filterDecay: 0.09, resMul: 0.45, attack: 0.002, decay: 0.12, sustain: 0.3, release: 0.035, gate: 0.6, drive: 0.2, level: 0.45 }
    case 'wobble':
      return { ...MONO_BASE, oscs: [saw(1, -8), saw(1, 8), sq(0.5, 0, 0.6)], stages: 2, cutoffMul: 0.25, envMod: 0.5, filterDecay: 0.3, resMul: 0.6, sustain: 0.95, release: 0.1, lfo: { rate: -2, depth: 4 }, drive: 0.7, gate: 3.5, level: 0.5 }
    case 'rumble':
      return { ...MONO_BASE, oscs: [sine(1, 0, 1), tri(1, 0, 0.5), saw(1, 0, 0.15)], cutoffMul: 0.12, envMod: 1.5, filterDecay: 0.12, resMul: 0.2, attack: 0.006, decay: 0.2, sustain: 0.25, release: 0.12, drive: 0.5, gate: 0.85, level: 0.6 }
    default: // sub
      return { ...MONO_BASE, oscs: [sine(1, 0, 1), tri(2, 0, 0.12)], cutoffMul: 0.35, envMod: 0.6, filterDecay: 0.3, resMul: 0.1, attack: 0.005, decay: 0.4, sustain: 0.85, release: 0.07, gate: 1.8, drive: 0.12, level: 0.62 }
  }
}

export function leadSpec(sound: LeadSound): MonoSpec {
  switch (sound) {
    case 'acid':
      return { ...bassSpec('acid303', 'square'), level: 0.3 }
    case 'supersaw':
      return { ...MONO_BASE, oscs: [saw(1, -22, 0.5), saw(1, -9, 0.5), saw(1, 0, 0.5), saw(1, 9, 0.5), saw(1, 22, 0.5), saw(2, 0, 0.2)], cutoffMul: 2, envMod: 1.2, filterDecay: 0.15, decay: 0.18, sustain: 0.55, release: 0.12, glide: 0.03, gate: 0.85, level: 0.22 }
    case 'bell':
      return { ...MONO_BASE, oscs: [sine(1, 0, 1)], fm: { ratio: 3.5, index: 3, decay: 0.45 }, cutoffMul: 4, envMod: 0, decay: 1.1, sustain: 0, release: 0.5, gate: 2, level: 0.32 }
    case 'hoover':
      return { ...MONO_BASE, oscs: [saw(1, -28), saw(1, 0), saw(1, 28), saw(0.5, 0, 0.6)], cutoffMul: 1.6, envMod: 0.8, filterDecay: 0.25, sustain: 0.8, release: 0.15, glide: 0.06, drive: 0.25, gate: 0.9, scoop: 0.82, level: 0.24 }
    case 'sine':
      return { ...MONO_BASE, oscs: [sine(1, 0, 1), tri(2, 0, 0.08)], cutoffMul: 3, envMod: 0, attack: 0.01, decay: 0.5, sustain: 0.5, release: 0.25, gate: 1.5, level: 0.6 }
    default: // pluck
      return { ...MONO_BASE, oscs: [saw(1, -7), saw(1, 7)], stages: 2, cutoffMul: 0.9, envMod: 4, filterDecay: 0.12, resMul: 0.3, attack: 0.002, decay: 0.28, sustain: 0, release: 0.12, gate: 0.9, level: 0.3 }
  }
}

/**
 * Voz monofónica persistente: los osciladores suenan siempre y la VCA abre y
 * cierra. Así funcionan los slides de la TB-303 (la nota se desliza sin reatacar).
 */
export class MonoVoice {
  readonly output: GainNode
  readonly spec: MonoSpec
  private oscs: OscillatorNode[] = []
  private filters: BiquadFilterNode[] = []
  private amp: GainNode
  private shaper: WaveShaperNode | null = null
  private mod: { osc: OscillatorNode; gain: GainNode } | null = null
  private lfo: { osc: OscillatorNode; gain: GainNode } | null = null
  private cutoff = 1000
  private res = 1
  private ctx: Ctx

  constructor(ctx: Ctx, spec: MonoSpec) {
    this.ctx = ctx
    this.spec = spec
    this.output = ctx.createGain()
    this.output.gain.value = spec.level
    this.amp = vca(ctx)
    const mix = ctx.createGain()
    for (const s of spec.oscs) {
      const o = ctx.createOscillator()
      o.type = s.type
      o.frequency.value = 110 * s.ratio
      o.detune.value = s.detune
      const g = ctx.createGain()
      g.gain.value = s.gain / Math.sqrt(spec.oscs.length)
      o.connect(g).connect(mix)
      o.start()
      this.oscs.push(o)
    }
    if (spec.fm) {
      const m = ctx.createOscillator()
      m.type = 'sine'
      const mg = ctx.createGain()
      mg.gain.value = 0
      m.connect(mg)
      for (const o of this.oscs) mg.connect(o.frequency)
      m.start()
      this.mod = { osc: m, gain: mg }
    }
    let node: AudioNode = mix
    for (let i = 0; i < spec.stages; i++) {
      const f = filter(ctx, 'lowpass', 1000, 1)
      node.connect(f)
      node = f
      this.filters.push(f)
    }
    if (spec.lfo) {
      const l = ctx.createOscillator()
      l.type = 'sine'
      l.frequency.value = Math.abs(spec.lfo.rate)
      const lg = ctx.createGain()
      lg.gain.value = 0
      l.connect(lg)
      for (const f of this.filters) lg.connect(f.frequency)
      l.start()
      this.lfo = { osc: l, gain: lg }
    }
    node.connect(this.amp)
    if (spec.drive > 0) {
      this.shaper = ctx.createWaveShaper()
      this.shaper.curve = driveCurve(spec.drive)
      this.shaper.oversample = '2x'
      this.amp.connect(this.shaper).connect(this.output)
    } else {
      this.amp.connect(this.output)
    }
  }

  /** Ajustes continuos del filtro (se oyen al instante, también con la nota sonando). */
  setParams(cutoff: number, resonance: number, bpm: number, now: number) {
    this.cutoff = cutoff
    this.res = resonance
    const base = this.base()
    this.filters.forEach((f, i) => {
      f.Q.setTargetAtTime(i === 0 ? Math.max(0.5, resonance * this.spec.resMul) : 0.7, now, 0.02)
      f.frequency.setTargetAtTime(base, now, 0.03)
    })
    if (this.lfo && this.spec.lfo) {
      const rate = this.spec.lfo.rate < 0 ? (bpm / 60) * -this.spec.lfo.rate : this.spec.lfo.rate
      this.lfo.osc.frequency.setTargetAtTime(rate, now, 0.05)
      this.lfo.gain.gain.setTargetAtTime(base * this.spec.lfo.depth, now, 0.05)
    }
  }

  private base() {
    return Math.min(16000, Math.max(40, this.cutoff * this.spec.cutoffMul))
  }

  noteOn(t: number, freq: number, vel: number, accent: boolean, legato: boolean) {
    const s = this.spec
    for (const [i, o] of this.oscs.entries()) {
      const target = freq * s.oscs[i].ratio
      o.frequency.cancelScheduledValues(t)
      if (legato) o.frequency.setTargetAtTime(target, t, s.glide / 3)
      else if (s.scoop) {
        o.frequency.setValueAtTime(target * s.scoop, t)
        o.frequency.setTargetAtTime(target, t, 0.03)
      } else o.frequency.setValueAtTime(target, t)
    }
    if (this.mod && s.fm) {
      this.mod.osc.frequency.setValueAtTime(freq * s.fm.ratio, t)
      if (!legato) {
        this.mod.gain.gain.cancelScheduledValues(t)
        this.mod.gain.gain.setValueAtTime(freq * s.fm.index, t)
        this.mod.gain.gain.setTargetAtTime(0, t, s.fm.decay / 3)
      }
    }
    if (legato) return // La 303 no reataca envolventes en un slide.

    const peak = accent ? vel * 1.25 : vel
    const g = this.amp.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(peak, t, Math.max(0.0008, s.attack / 3))
    g.setTargetAtTime(peak * s.sustain + MIN, t + s.attack, s.decay / 3)

    const base = this.base()
    const top = Math.min(18000, base * (1 + s.envMod * (accent ? 1.9 : 1)))
    const fDecay = s.filterDecay * (accent ? 0.55 : 1)
    for (const f of this.filters) {
      f.frequency.cancelScheduledValues(t)
      f.frequency.setTargetAtTime(top, t, 0.0015)
      f.frequency.setTargetAtTime(base, t + 0.004, fDecay / 3)
    }
    if (accent && this.filters[0]) {
      // Acento 303: la resonancia "chilla" un instante.
      const q = this.filters[0].Q
      const baseQ = Math.max(0.5, this.res * s.resMul)
      q.cancelScheduledValues(t)
      q.setValueAtTime(baseQ * 1.4, t)
      q.setTargetAtTime(baseQ, t + 0.02, 0.05)
    }
  }

  noteOff(t: number) {
    const g = this.amp.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(0, t, this.spec.release / 3)
  }

  /** Corta el sonido ya (stop/pausa). */
  silence(now: number) {
    this.amp.gain.cancelScheduledValues(now)
    this.amp.gain.setTargetAtTime(0, now, 0.01)
  }

  dispose() {
    const now = this.ctx.currentTime
    this.silence(now)
    const stopAt = now + 0.1
    for (const o of this.oscs) o.stop(stopAt)
    this.mod?.osc.stop(stopAt)
    this.lfo?.osc.stop(stopAt)
    setTimeout(() => this.output.disconnect(), 200)
  }
}

export type SampleGroupKind = 'sax' | 'marimba' | 'upright'
export type LeadVoice = MonoVoice | SampleVoice
export type BassVoice = MonoVoice | SampleVoice

/**
 * Voz monofónica por muestras grabadas ('sax', 'marimba', 'upright').
 * Aproxima slides con rampa de playbackRate y cae a MonoVoice si faltan muestras.
 */
export class SampleVoice {
  readonly output: GainNode
  readonly spec: { gate: number }
  private ctx: Ctx
  private group: SampleGroupKind
  private filter: BiquadFilterNode
  private amp: GainNode
  private cutoff = 6000
  private vibOsc: OscillatorNode | null = null
  private vibGain: GainNode | null = null
  private active: { src: AudioBufferSourceNode; baseRate: number; baseMidi: number; stopAt: number } | null = null
  private fallback: MonoVoice | null = null

  constructor(ctx: Ctx, group: SampleGroupKind) {
    this.ctx = ctx
    this.group = group
    this.spec = { gate: group === 'sax' ? 0.92 : group === 'upright' ? 1.1 : 0.72 }
    this.output = ctx.createGain()
    this.output.gain.value = group === 'sax' ? 1.1 : group === 'upright' ? 0.95 : 0.7
    this.filter = filter(ctx, 'lowpass', group === 'upright' ? 2400 : 6000, 0.8)
    this.amp = vca(ctx)
    this.amp.connect(this.filter).connect(this.output)

    if (group === 'sax') {
      this.vibOsc = ctx.createOscillator()
      this.vibOsc.type = 'sine'
      this.vibOsc.frequency.value = 5.2
      this.vibGain = ctx.createGain()
      this.vibGain.gain.value = 0
      this.vibOsc.connect(this.vibGain)
      this.vibOsc.start()
    }
  }

  setParams(cutoff: number, resonance: number, bpm: number, now: number) {
    this.cutoff = cutoff
    const target = this.group === 'upright' ? Math.min(8000, Math.max(180, cutoff * 0.9)) : Math.min(16000, Math.max(250, cutoff))
    this.filter.frequency.setTargetAtTime(target, now, 0.03)
    this.filter.Q.setTargetAtTime(Math.min(6, Math.max(0.5, resonance * 0.25)), now, 0.02)
    this.fallback?.setParams(cutoff, resonance, bpm, now)
  }

  private ensureFallback(): MonoVoice {
    if (!this.fallback) {
      const spec =
        this.group === 'upright'
          ? bassSpec('sub', 'triangle')
          : leadSpec(this.group === 'sax' ? 'sine' : 'bell')
      this.fallback = new MonoVoice(this.ctx, spec)
      this.fallback.output.connect(this.output)
    }
    return this.fallback
  }

  noteOn(t: number, freq: number, vel: number, accent: boolean, legato: boolean) {
    let midi = Math.round(69 + 12 * Math.log2(freq / 440))
    if (this.group === 'sax') while (midi > 79) midi -= 12

    const hit = pitchedSample(this.group, midi, vel, hitRandom(t, 11 + midi))
    if (!hit) {
      this.stopActive(t)
      this.ensureFallback().noteOn(t, freq, vel, accent, legato)
      return
    }

    if (legato && this.active && t < this.active.stopAt - 0.05) {
      const targetRate = this.active.baseRate * Math.pow(2, (midi - this.active.baseMidi) / 12)
      this.active.src.playbackRate.cancelScheduledValues(t)
      this.active.src.playbackRate.setTargetAtTime(targetRate, t, this.group === 'upright' ? 0.03 : 0.025)
      if (this.group !== 'marimba') {
        const dyn = this.group === 'upright' ? 650 + vel * 2400 : 1400 + vel * 5500
        this.filter.frequency.setTargetAtTime(Math.max(220, Math.min(this.cutoff, dyn * (accent ? 1.25 : 1))), t, 0.02)
      }
      return
    }

    this.stopActive(t + 0.015)
    const src = this.ctx.createBufferSource()
    src.buffer = hit.buffer
    src.playbackRate.setValueAtTime(hit.rate, t)
    if (this.vibGain) {
      const vib = this.vibGain
      vib.connect(src.detune)
      // Suelta la conexión al terminar: en una canción de 60 min no se acumulan nodos.
      src.onended = () => {
        try {
          vib.disconnect(src.detune)
        } catch {
          // ya desconectado
        }
      }
      vib.gain.cancelScheduledValues(t)
      vib.gain.setValueAtTime(0, t)
      vib.gain.setTargetAtTime(accent ? 18 : 12, t + 0.1, 0.08)
    }
    src.connect(this.amp)

    const peak = accent ? vel * 1.2 : vel
    const g = this.amp.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(MIN, t)
    g.linearRampToValueAtTime(peak, t + (this.group === 'sax' ? 0.018 : this.group === 'upright' ? 0.004 : 0.002))
    if (this.group === 'marimba') g.setTargetAtTime(peak * 0.2, t + 0.02, 0.12)
    else if (this.group === 'upright') g.setTargetAtTime(peak * 0.35, t + 0.02, 0.28)
    else g.setTargetAtTime(peak * 0.85, t + 0.03, 0.08)

    const baseCut =
      this.group === 'sax'
        ? (1400 + vel * 5500) * (accent ? 1.25 : 1)
        : this.group === 'upright'
          ? (650 + vel * 2400) * (accent ? 1.25 : 1)
          : 2400 + vel * 6500
    this.filter.frequency.cancelScheduledValues(t)
    this.filter.frequency.setTargetAtTime(Math.max(200, Math.min(this.cutoff, baseCut)), t, 0.01)

    const stopAt = t + hit.buffer.duration / hit.rate
    src.start(t)
    src.stop(stopAt)
    this.active = { src, baseRate: hit.rate, baseMidi: midi, stopAt }
  }

  noteOff(t: number) {
    this.fallback?.noteOff(t)
    this.amp.gain.cancelScheduledValues(t)
    this.amp.gain.setTargetAtTime(MIN, t, this.group === 'upright' ? 0.08 : this.group === 'sax' ? 0.045 : 0.035)
  }

  private stopActive(when: number) {
    if (!this.active) return
    try {
      this.active.src.stop(when)
    } catch {
      // ya parado
    }
    this.active = null
  }

  silence(now: number) {
    this.fallback?.silence(now)
    this.amp.gain.cancelScheduledValues(now)
    this.amp.gain.setTargetAtTime(0, now, 0.01)
    this.stopActive(now + 0.05)
  }

  dispose() {
    const now = this.ctx.currentTime
    this.silence(now)
    this.fallback?.dispose()
    try {
      this.vibOsc?.stop(now + 0.1)
    } catch {
      // ya parado
    }
    setTimeout(() => this.output.disconnect(), 200)
  }
}

export { SampleVoice as SampleLead }

// ------------------------------------------------------ Acordes (polifónico)

interface PitchedChordOpts {
  group: PitchedGroup
  gainMul: number
  filterBase: number
  filterVel: number
  releaseStart: number
  releaseTc: number
  tail: number
  tremolo?: boolean
}

function fmMalletChord(ctx: Ctx, out: AudioNode, t: number, freqs: number[], dur: number, vel: number, vibes: boolean) {
  const perNote = vel / Math.sqrt(freqs.length)
  const end = t + dur
  let dest: AudioNode = out
  if (vibes) {
    const trem = ctx.createGain()
    trem.gain.value = 0.86
    trem.connect(out)
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.14
    osc(ctx, 'sine', 5.2, t, Math.max(end, t + 0.35) + 2.2).connect(lfoGain).connect(trem.gain)
    dest = trem
  }
  for (const fr of freqs) {
    const stop = vibes ? Math.max(end, t + 0.35) + 2.0 : t + 0.55
    const car = osc(ctx, 'sine', fr, t, stop)
    const mod = osc(ctx, 'sine', fr * (vibes ? 3.5 : 4), t, t + 0.35)
    const mg = ctx.createGain()
    mg.gain.setValueAtTime(fr * (vibes ? 2.4 : 3.2), t)
    mg.gain.setTargetAtTime(0, t, vibes ? 0.18 : 0.05)
    mod.connect(mg).connect(car.frequency)
    const g = vca(ctx)
    g.gain.setValueAtTime(MIN, t)
    g.gain.linearRampToValueAtTime(perNote, t + 0.002)
    g.gain.setTargetAtTime(MIN, vibes ? Math.max(end, t + 0.35) : t + 0.02, vibes ? 0.55 : 0.09)
    car.connect(g).connect(dest)
  }
}

function pitchedChord(ctx: Ctx, out: AudioNode, t: number, freqs: number[], vel: number, o: PitchedChordOpts): boolean {
  const perNote = vel / Math.sqrt(freqs.length)
  let dest: AudioNode = out
  if (o.tremolo) {
    const trem = ctx.createGain()
    trem.gain.value = 0.86
    trem.connect(out)
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.14
    osc(ctx, 'sine', 5.2, t, o.releaseStart + o.tail + 0.1).connect(lfoGain).connect(trem.gain)
    dest = trem
  }
  let played = false
  for (const fr of freqs) {
    const midi = Math.round(69 + 12 * Math.log2(fr / 440))
    const s = pitchedSample(o.group, midi, vel, hitRandom(t, 13 + midi))
    if (!s) break
    played = true
    const src = ctx.createBufferSource()
    src.buffer = s.buffer
    src.playbackRate.value = s.rate
    const tone = filter(ctx, 'lowpass', o.filterBase + vel * o.filterVel, 0.5)
    const g = ctx.createGain()
    g.gain.setValueAtTime(perNote * o.gainMul, t)
    g.gain.setTargetAtTime(MIN, o.releaseStart, o.releaseTc)
    src.connect(tone).connect(g).connect(dest)
    src.start(t)
    src.stop(Math.min(t + s.buffer.duration / s.rate, o.releaseStart + o.tail))
  }
  return played
}

/**
 * Dispara un acorde completo. Cada nota crea sus osciladores y se destruye al
 * terminar, como una voz de sintetizador polifónico.
 */
export function chord(
  ctx: Ctx,
  out: AudioNode,
  noiseBuf: AudioBuffer,
  t: number,
  freqs: number[],
  dur: number,
  vel: number,
  sound: ChordSound,
  cutoff: number,
  resonance: number,
) {
  const perNote = vel / Math.sqrt(freqs.length)
  const end = t + dur
  const sustainVoice = (attack: number, sustain: number, release: number, level: number) => {
    const g = vca(ctx)
    g.gain.setValueAtTime(MIN, t)
    g.gain.linearRampToValueAtTime(level, t + attack)
    g.gain.setTargetAtTime(level * sustain, t + attack, 0.2)
    g.gain.setTargetAtTime(MIN, end, release / 3)
    return { g, stop: end + release * 2 + 0.05 }
  }

  switch (sound) {
    case 'widepad': {
      // Pad moderno ancho: sierras desafinadas repartidas a izquierda y derecha.
      const lp = filter(ctx, 'lowpass', Math.min(16000, cutoff * 1.3), 0.7)
      lp.frequency.setValueAtTime(cutoff * 0.6, t)
      lp.frequency.linearRampToValueAtTime(Math.min(16000, cutoff * 1.3), t + Math.min(0.8, dur * 0.6))
      const hp = filter(ctx, 'highpass', 220)
      lp.connect(hp).connect(out)
      for (const fr of freqs) {
        const { g, stop } = sustainVoice(Math.min(0.25, dur * 0.3), 0.85, 0.7, perNote * 0.4)
        for (const [det, side] of [
          [-17, -0.9],
          [-6, -0.4],
          [6, 0.4],
          [17, 0.9],
        ] as const) {
          osc(ctx, 'sawtooth', fr, t, stop, det).connect(pan(ctx, side)).connect(g)
        }
        g.connect(lp)
      }
      return
    }
    case 'vocal': {
      // "Vocal chops": sierras por tres filtros de formante (vocal "ah"), como en el house actual.
      const mix = ctx.createGain()
      mix.gain.value = 1.8
      mix.connect(out)
      const voiceBus = ctx.createGain()
      for (const [fr0, q, gain] of [
        [800, 8, 1],
        [1150, 9, 0.6],
        [2900, 10, 0.25],
      ] as const) {
        const bp = filter(ctx, 'bandpass', fr0, q)
        const fg = ctx.createGain()
        fg.gain.value = gain
        voiceBus.connect(bp).connect(fg).connect(mix)
      }
      for (const [i, fr] of freqs.entries()) {
        const g = vca(ctx)
        g.gain.setValueAtTime(MIN, t)
        g.gain.linearRampToValueAtTime(perNote * 0.9, t + 0.008)
        g.gain.setTargetAtTime(perNote * 0.7, t + 0.01, 0.1)
        g.gain.setTargetAtTime(MIN, end, 0.04)
        osc(ctx, 'sawtooth', fr, t, end + 0.25, (i % 2 ? 1 : -1) * 5).connect(g).connect(voiceBus)
      }
      return
    }
    case 'futurepluck': {
      // Pluck moderno: capas de sierra con filtro rápido, abierto en estéreo.
      const lp = filter(ctx, 'lowpass', cutoff, 1.2)
      lp.frequency.setValueAtTime(Math.min(16000, cutoff * 5), t)
      lp.frequency.setTargetAtTime(cutoff * 0.4, t, 0.06)
      lp.connect(out)
      for (const fr of freqs) {
        const g = vca(ctx)
        g.gain.setValueAtTime(MIN, t)
        g.gain.linearRampToValueAtTime(perNote * 0.6, t + 0.002)
        g.gain.setTargetAtTime(MIN, t + 0.002, 0.16)
        const stop = t + 1
        for (const [det, side] of [
          [-10, -0.6],
          [0, 0],
          [10, 0.6],
        ] as const) {
          osc(ctx, 'sawtooth', fr, t, stop, det).connect(pan(ctx, side)).connect(g)
        }
        const oct = ctx.createGain()
        oct.gain.value = 0.3
        osc(ctx, 'square', fr * 2, t, stop).connect(oct).connect(g)
        g.connect(lp)
      }
      return
    }
    case 'rhodes': {
      for (const fr of freqs) {
        const stop = end + 0.6
        const car = osc(ctx, 'sine', fr, t, stop)
        const m1 = osc(ctx, 'sine', fr, t, stop)
        const m1g = ctx.createGain()
        m1g.gain.setValueAtTime(fr * 1.6, t)
        m1g.gain.setTargetAtTime(fr * 0.15, t, 0.25)
        m1.connect(m1g).connect(car.frequency)
        const m2 = osc(ctx, 'sine', fr * 14, t, t + 0.2)
        const m2g = ctx.createGain()
        m2g.gain.setValueAtTime(fr * 0.9, t)
        m2g.gain.setTargetAtTime(0, t, 0.012)
        m2.connect(m2g).connect(car.frequency)
        const g = vca(ctx)
        g.gain.setValueAtTime(MIN, t)
        g.gain.linearRampToValueAtTime(perNote, t + 0.002)
        g.gain.setTargetAtTime(perNote * 0.05, t + 0.002, 0.9)
        g.gain.setTargetAtTime(MIN, end, 0.12)
        car.connect(g).connect(out)
      }
      return
    }
    case 'organ': {
      for (const fr of freqs) {
        const { g, stop } = sustainVoice(0.003, 0.55, 0.06, perNote)
        for (const [ratio, gain] of [
          [1, 1],
          [2, 0.5],
          [3, 0.32],
          [4, 0.22],
          [6, 0.12],
        ] as const) {
          const og = ctx.createGain()
          og.gain.value = gain * 0.45
          osc(ctx, 'sine', fr * ratio, t, stop).connect(og).connect(g)
        }
        g.connect(out)
      }
      // Click de tecla de órgano.
      const n = noise(ctx, noiseBuf, t, 0.01)
      const ng = vca(ctx)
      perc(ng.gain, t, vel * 0.08, 0.0005, 0.006)
      n.connect(filter(ctx, 'bandpass', 3000)).connect(ng).connect(out)
      return
    }
    case 'grand': {
      // Piano de cola real (Kawai, CC0): cada nota es la muestra más cercana afinada.
      const releaseStart = Math.max(end, t + 0.12)
      if (pitchedChord(ctx, out, t, freqs, vel, { group: 'piano', gainMul: 1.25, filterBase: 1800, filterVel: 9000, releaseStart, releaseTc: 0.18, tail: 1.2 })) return
      // Sin muestras: piano FM.
      return chord(ctx, out, noiseBuf, t, freqs, dur, vel, 'piano', cutoff, resonance)
    }
    case 'vibes': {
      // Vibráfono real (CC0): trémolo suave ~5 Hz y cola larga; respaldo FM.
      const releaseStart = Math.max(end, t + 0.35)
      if (pitchedChord(ctx, out, t, freqs, vel, { group: 'vibes', gainMul: 1.15, filterBase: 2200, filterVel: 6500, releaseStart, releaseTc: 0.55, tail: 2.2, tremolo: true })) return
      return fmMalletChord(ctx, out, t, freqs, dur, vel, true)
    }
    case 'marimba': {
      // Marimba real (CC0): corta y seca; respaldo FM percusivo.
      const releaseStart = Math.max(t + 0.08, Math.min(end, t + 0.24))
      if (pitchedChord(ctx, out, t, freqs, vel, { group: 'marimba', gainMul: 1.25, filterBase: 2200, filterVel: 5500, releaseStart, releaseTc: 0.08, tail: 0.45 })) return
      return fmMalletChord(ctx, out, t, freqs, dur, vel, false)
    }
    case 'strings': {
      // Cuerdas reales (VSCO-2 CE): ataque lento ~0.22 s, cola larga y crossfade si supera 3.5 s.
      const lp = filter(ctx, 'lowpass', Math.min(16000, cutoff * 1.35), 0.7)
      lp.connect(out)
      const tail = 2.4
      const relStart = Math.max(end, t + 0.35)
      let played = false
      for (const fr of freqs) {
        const midi = Math.round(69 + 12 * Math.log2(fr / 440))
        const s = pitchedSample('strings', midi, vel, hitRandom(t, 17 + midi))
        if (!s) break
        played = true
        const natural = s.buffer.duration / s.rate
        const step = Math.max(0.6, natural - 0.55)
        const needEnd = relStart + 0.6
        for (let seg = t, idx = 0; seg < needEnd && idx < 8; seg += step, idx++) {
          const src = ctx.createBufferSource()
          src.buffer = s.buffer
          src.playbackRate.value = s.rate
          const g = vca(ctx)
          const level = perNote * 0.85
          const atk = idx === 0 ? 0.22 : 0.45
          g.gain.setValueAtTime(MIN, seg)
          g.gain.linearRampToValueAtTime(level, seg + atk)
          const segEnd = seg + step + 0.45
          if (segEnd < relStart) {
            g.gain.setValueAtTime(level, seg + step)
            g.gain.linearRampToValueAtTime(MIN, segEnd)
          } else {
            g.gain.setTargetAtTime(MIN, relStart, 0.65)
          }
          src.connect(g).connect(lp)
          src.start(seg)
          src.stop(Math.min(seg + natural, relStart + tail))
        }
      }
      if (played) return
      return chord(ctx, out, noiseBuf, t, freqs, dur, vel, 'widepad', cutoff, resonance)
    }
    case 'brass': {
      // Stab de metales (trompeta >= 60, trombón < 60 y refuerzo de octava grave), ataque inmediato y corto.
      const lp = filter(ctx, 'lowpass', Math.min(16000, cutoff * 2.2), 0.9)
      lp.frequency.setValueAtTime(Math.min(16000, cutoff * 2.2), t)
      lp.frequency.setTargetAtTime(Math.max(900, cutoff * 0.9), t + 0.02, 0.06)
      lp.connect(out)
      const hold = Math.max(0.08, Math.min(dur, 0.28))
      let played = false
      for (const [i, fr] of freqs.entries()) {
        const midi = Math.round(69 + 12 * Math.log2(fr / 440))
        const primary = midi >= 60 ? 'trumpet' : 'trombone'
        const r = hitRandom(t, 19 + midi)
        const s = pitchedSample(primary, midi, vel, r) ?? pitchedSample(primary === 'trumpet' ? 'trombone' : 'trumpet', midi, vel, r)
        if (!s) break
        played = true
        const triggerBrass = (sample: { buffer: AudioBuffer; rate: number }, gainMul: number) => {
          const src = ctx.createBufferSource()
          src.buffer = sample.buffer
          src.playbackRate.value = sample.rate
          const g = vca(ctx)
          g.gain.setValueAtTime(MIN, t)
          g.gain.linearRampToValueAtTime(perNote * gainMul, t + 0.006)
          g.gain.setTargetAtTime(MIN, t + hold, 0.07)
          src.connect(g).connect(lp)
          src.start(t)
          src.stop(Math.min(t + sample.buffer.duration / sample.rate, t + hold + 0.45))
        }
        triggerBrass(s, 2.1)
        if (i === 0 && midi >= 60) {
          const subTbn = pitchedSample('trombone', midi - 12, vel, 1 - r)
          if (subTbn) triggerBrass(subTbn, 1.0)
        }
      }
      if (played) return
      return chord(ctx, out, noiseBuf, t, freqs, Math.min(dur, 0.35), vel, 'dubstab', cutoff, resonance)
    }
    case 'piano': {
      // Piano house estilo M1: FM brillante con caída rápida.
      for (const fr of freqs) {
        const stop = end + 0.5
        const car = osc(ctx, 'sine', fr, t, stop)
        const m = osc(ctx, 'sine', fr, t, stop)
        const mg = ctx.createGain()
        mg.gain.setValueAtTime(fr * 3.2, t)
        mg.gain.setTargetAtTime(fr * 0.4, t, 0.1)
        m.connect(mg).connect(car.frequency)
        const m2 = osc(ctx, 'sine', fr * 4, t, t + 0.3)
        const m2g = ctx.createGain()
        m2g.gain.setValueAtTime(fr * 0.8, t)
        m2g.gain.setTargetAtTime(0, t, 0.035)
        m2.connect(m2g).connect(car.frequency)
        const body = osc(ctx, 'triangle', fr, t, stop)
        const bg = ctx.createGain()
        bg.gain.value = 0.3
        const g = vca(ctx)
        g.gain.setValueAtTime(MIN, t)
        g.gain.linearRampToValueAtTime(perNote, t + 0.002)
        g.gain.setTargetAtTime(perNote * 0.1, t + 0.002, 0.4)
        g.gain.setTargetAtTime(MIN, end, 0.08)
        car.connect(g)
        body.connect(bg).connect(g)
        g.connect(out)
      }
      return
    }
    case 'supersaw': {
      const lp = filter(ctx, 'lowpass', Math.min(16000, cutoff * 1.6), 0.8)
      const hp = filter(ctx, 'highpass', 180)
      lp.connect(hp).connect(out)
      for (const fr of freqs) {
        const { g, stop } = sustainVoice(0.02, 0.85, 0.45, perNote * 0.45)
        for (const det of [-24, -11, 0, 11, 24]) osc(ctx, 'sawtooth', fr, t, stop, det).connect(g)
        const up = ctx.createGain()
        up.gain.value = 0.3
        osc(ctx, 'sawtooth', fr * 2, t, stop, 5).connect(up).connect(g)
        g.connect(lp)
      }
      return
    }
    case 'hoover': {
      const lp = filter(ctx, 'lowpass', Math.min(16000, cutoff * 1.5), 1.2)
      lp.connect(out)
      for (const fr of freqs) {
        const { g, stop } = sustainVoice(0.01, 0.9, 0.2, perNote * 0.5)
        for (const det of [-30, 0, 30]) {
          const o = osc(ctx, 'sawtooth', fr * 0.8, t, stop, det)
          o.frequency.setTargetAtTime(fr, t, 0.035)
          o.connect(g)
        }
        g.connect(lp)
      }
      return
    }
    case 'dubstab':
    case 'pluck': {
      const dub = sound === 'dubstab'
      const lp = filter(ctx, 'lowpass', cutoff, dub ? Math.max(1, resonance * 0.5) : 1.5)
      const top = Math.min(16000, cutoff * (dub ? 3 : 4))
      lp.frequency.setValueAtTime(top, t)
      lp.frequency.setTargetAtTime(cutoff * (dub ? 0.35 : 0.5), t, dub ? 0.05 : 0.07)
      lp.connect(out)
      for (const fr of freqs) {
        const g = vca(ctx)
        g.gain.setValueAtTime(MIN, t)
        g.gain.linearRampToValueAtTime(perNote * 0.7, t + 0.002)
        g.gain.setTargetAtTime(perNote * (dub ? 0.12 : 0.02), t + 0.002, dub ? 0.08 : 0.12)
        g.gain.setTargetAtTime(MIN, end, 0.05)
        const stop = end + 0.3
        osc(ctx, 'sawtooth', fr, t, stop, -6).connect(g)
        osc(ctx, dub ? 'sawtooth' : 'square', fr, t, stop, 6).connect(g)
        g.connect(lp)
      }
      return
    }
    default: {
      // Juno: dos sierras desafinadas + sub, filtro con envolvente suave (chorus en la mezcla).
      const lp = filter(ctx, 'lowpass', cutoff, 0.9)
      lp.frequency.setValueAtTime(Math.min(16000, cutoff * 2.2), t)
      lp.frequency.setTargetAtTime(cutoff * 0.85, t, 0.35)
      lp.connect(out)
      for (const fr of freqs) {
        const { g, stop } = sustainVoice(0.03, 0.75, 0.6, perNote * 0.55)
        osc(ctx, 'sawtooth', fr, t, stop, -8).connect(g)
        osc(ctx, 'sawtooth', fr, t, stop, 8).connect(g)
        const sub = ctx.createGain()
        sub.gain.value = 0.25
        osc(ctx, 'square', fr / 2, t, stop).connect(sub).connect(g)
        g.connect(lp)
      }
    }
  }
}
