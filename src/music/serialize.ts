import { GENRES } from './genres'
import { SCALES } from './theory'
import { emptySteps } from './generate'
import { BARS, STEPS, TRACK_IDS, type Song, type Step, type Synth, type Track } from './types'

const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key)

function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback
}

export const FILE_KIND = 'electro-gen/song'

export function songToJson(song: Song): string {
  return JSON.stringify({ kind: FILE_KIND, ...song }, null, 2)
}

export class SongFormatError extends Error {}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

function num(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new SongFormatError(`Campo inválido: ${field}`)
  return v
}

function parseStep(raw: unknown, where: string): Step {
  if (!raw || typeof raw !== 'object') throw new SongFormatError(`Paso inválido en ${where}`)
  const s = raw as Record<string, unknown>
  return {
    on: Boolean(s.on),
    accent: Boolean(s.accent),
    slide: Boolean(s.slide),
    degree: typeof s.degree === 'number' && Number.isFinite(s.degree) ? Math.round(s.degree) : 0,
  }
}

/** Lee y valida un JSON de canción. Lanza SongFormatError con un mensaje legible si no es válido. */
export function songFromJson(text: string): Song {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new SongFormatError('El archivo no es un JSON válido.')
  }
  if (!data || typeof data !== 'object') throw new SongFormatError('El archivo no contiene una canción.')
  const d = data as Record<string, unknown>
  if (d.kind !== undefined && d.kind !== FILE_KIND) throw new SongFormatError('El archivo no es de electro-gen.')
  if (d.version !== 1) throw new SongFormatError('Versión de archivo no compatible.')
  if (typeof d.genre !== 'string' || !own(GENRES, d.genre)) throw new SongFormatError('Género desconocido.')
  if (typeof d.scale !== 'string' || !own(SCALES, d.scale)) throw new SongFormatError('Escala desconocida.')
  const chordSize = num(d.chordSize, 'chordSize')
  if (![3, 4, 5].includes(chordSize)) throw new SongFormatError('Tamaño de acorde inválido.')
  if (!Array.isArray(d.progression) || d.progression.length !== BARS) throw new SongFormatError('Progresión inválida.')

  const synthRaw = (d.synth ?? {}) as Record<string, unknown>
  const waves = ['sawtooth', 'square', 'sine', 'triangle'] as const
  const bassWave = waves.includes(synthRaw.bassWave as never) ? (synthRaw.bassWave as Song['synth']['bassWave']) : 'sawtooth'

  const tracksRaw = d.tracks as Record<string, unknown> | undefined
  if (!tracksRaw || typeof tracksRaw !== 'object') throw new SongFormatError('Faltan las pistas.')
  const tracks = {} as Record<string, Track>
  for (const id of TRACK_IDS) {
    const t = tracksRaw[id] as Record<string, unknown> | undefined
    if (!t && id === 'perc') {
      // Archivos de la primera versión no tenían canal de percusión.
      tracks[id] = { id, steps: emptySteps(), muted: false, solo: false, volume: 0 }
      continue
    }
    if (!t || !Array.isArray(t.steps) || t.steps.length !== STEPS) throw new SongFormatError(`Pista inválida: ${id}`)
    tracks[id] = {
      id,
      steps: t.steps.map((s, i) => parseStep(s, `${id}[${i}]`)),
      muted: Boolean(t.muted),
      solo: Boolean(t.solo),
      volume: typeof t.volume === 'number' && Number.isFinite(t.volume) ? clamp(t.volume, -40, 6) : 0,
    }
  }

  return {
    version: 1,
    genre: d.genre as Song['genre'],
    seed: Math.trunc(num(d.seed, 'seed')),
    bpm: clamp(num(d.bpm, 'bpm'), 60, 220),
    swing: clamp(num(d.swing, 'swing'), 0, 1),
    root: clamp(Math.round(num(d.root, 'root')), 24, 72),
    scale: d.scale as Song['scale'],
    chordSize: chordSize as Song['chordSize'],
    progression: d.progression.map((p, i) => Math.round(num(p, `progression[${i}]`))),
    synth: parseSynth(synthRaw, GENRES[d.genre as Song['genre']].synth, bassWave),
    tracks: tracks as Song['tracks'],
  }
}

const optNum = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback

/** Campos de sonido: los que falten se toman del preset del género. */
function parseSynth(raw: Record<string, unknown>, preset: Synth, bassWave: Synth['bassWave']): Synth {
  return {
    cutoff: clamp(num(raw.cutoff, 'synth.cutoff'), 60, 18000),
    resonance: clamp(num(raw.resonance, 'synth.resonance'), 0.1, 30),
    bassWave,
    kickDrive: optNum(raw.kickDrive, 0, 0, 1),
    kickTune: optNum(raw.kickTune, preset.kickTune, 30, 90),
    kickDecay: optNum(raw.kickDecay, preset.kickDecay, 0.08, 1.6),
    era: oneOf(raw.era, ['modern', 'classic'] as const, preset.era),
    drumKit: oneOf(raw.drumKit, ['modern', '909', '808', '707', 'gabber'] as const, preset.drumKit),
    clapSound: oneOf(raw.clapSound, ['clap', 'snare', 'rim'] as const, preset.clapSound),
    percSound: oneOf(raw.percSound, ['shaker', 'conga', 'cowbell', 'rim', 'tom', 'tambourine', 'bongo', 'woodblock', 'triangle'] as const, preset.percSound),
    bassSound: oneOf(raw.bassSound, ['fm', 'growl', 'acid303', 'sub', 'reese', 'organ', 'rolling', 'wobble', 'rumble', 'upright'] as const, preset.bassSound),
    chordSound: oneOf(
      raw.chordSound,
      ['widepad', 'vocal', 'futurepluck', 'juno', 'rhodes', 'organ', 'piano', 'grand', 'vibes', 'marimba', 'strings', 'brass', 'supersaw', 'dubstab', 'hoover', 'pluck'] as const,
      preset.chordSound,
    ),
    leadSound: oneOf(raw.leadSound, ['pluck', 'acid', 'supersaw', 'bell', 'hoover', 'sine', 'sax', 'marimba'] as const, preset.leadSound),
    chordGate: optNum(raw.chordGate, preset.chordGate, 0.25, 16),
    reverb: optNum(raw.reverb, preset.reverb, 0, 1),
    delay: optNum(raw.delay, preset.delay, 0, 1),
    sidechain: optNum(raw.sidechain, preset.sidechain, 0, 1),
  }
}
