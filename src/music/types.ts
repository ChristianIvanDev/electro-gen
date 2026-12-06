// Tipos del estado de una canción. Todo es serializable a JSON (sin objetos de Tone.js).

export const STEPS = 16
export const BARS = 4

export type GenreId =
  | 'house'
  | 'deep-house'
  | 'tech-house'
  | 'acid'
  | 'techno'
  | 'minimal'
  | 'trance'
  | 'progressive'
  | 'hardcore'
  | 'jazz-house'
  | 'drum-and-bass'
  | 'uk-garage'
  | 'dubstep'

export type TrackId = 'kick' | 'clap' | 'hats' | 'perc' | 'bass' | 'chords' | 'lead'

export const TRACK_IDS: TrackId[] = ['kick', 'clap', 'hats', 'perc', 'bass', 'chords', 'lead']

export interface Step {
  on: boolean
  /** Golpe acentuado (más volumen y, en el bajo, más filtro). */
  accent: boolean
  /** Ligadura al paso siguiente (glide estilo TB-303). Solo bajo y lead. */
  slide: boolean
  /**
   * Nota relativa a la tónica del acorde del compás, en grados de la escala
   * (0 = tónica, 2 = tercera, 4 = quinta, 7 = octava en escalas de 7 notas).
   * En los hats: 0 = cerrado, 1 = abierto. En el resto de la batería se ignora.
   */
  degree: number
}

export interface Track {
  id: TrackId
  steps: Step[]
  muted: boolean
  solo: boolean
  /** Volumen del canal en dB (0 = nominal). */
  volume: number
}

export type ScaleId = 'minor' | 'major' | 'dorian' | 'phrygian' | 'mixolydian' | 'harmonicMinor'

/** Tipo de acorde: cuántas notas apiladas por terceras (3 = tríada, 4 = 7ª, 5 = 9ª). */
export type ChordSize = 3 | 4 | 5

/** Caja de ritmos que inspira la síntesis de la batería. */
export type DrumKit = 'modern' | '909' | '808' | '707' | 'gabber'
export type ClapSound = 'clap' | 'snare' | 'rim'
export type PercSound = 'shaker' | 'conga' | 'cowbell' | 'rim' | 'tom' | 'tambourine' | 'bongo' | 'woodblock' | 'triangle'
export type BassSound = 'fm' | 'growl' | 'acid303' | 'sub' | 'reese' | 'organ' | 'rolling' | 'wobble' | 'rumble' | 'upright'
export type ChordSound = 'widepad' | 'vocal' | 'futurepluck' | 'juno' | 'rhodes' | 'organ' | 'piano' | 'grand' | 'vibes' | 'marimba' | 'strings' | 'brass' | 'supersaw' | 'dubstab' | 'hoover' | 'pluck'
export type LeadSound = 'pluck' | 'acid' | 'supersaw' | 'bell' | 'hoover' | 'sine' | 'sax' | 'marimba'

/** Paleta: moderna (capas, estéreo, procesado) o clásica (máquinas analógicas de los 80/90). */
export type SoundEra = 'modern' | 'classic'

export interface Synth {
  era: SoundEra
  /** Frecuencia de corte del filtro de bajo/acordes/lead, en Hz. */
  cutoff: number
  /** Resonancia (Q) del filtro. */
  resonance: number
  /** Forma de onda del bajo 303. */
  bassWave: 'sawtooth' | 'square' | 'sine' | 'triangle'
  /** Saturación del bombo (0-1); alta en Hardcore. */
  kickDrive: number
  /** Afinación del bombo en Hz. */
  kickTune: number
  /** Caída del bombo en segundos. */
  kickDecay: number
  drumKit: DrumKit
  clapSound: ClapSound
  percSound: PercSound
  bassSound: BassSound
  chordSound: ChordSound
  leadSound: LeadSound
  /** Duración de los acordes en pasos (0.5 = stab, 16 = pad de compás entero). */
  chordGate: number
  /** Envíos de efectos y bombeo (0-1). */
  reverb: number
  delay: number
  sidechain: number
}

export interface Song {
  version: 1
  genre: GenreId
  seed: number
  bpm: number
  /** Swing de 0 a 1 aplicado a semicorcheas. */
  swing: number
  /** Tónica como número MIDI (p. ej. 45 = La2). */
  root: number
  scale: ScaleId
  chordSize: ChordSize
  /** Grado de la escala de cada compás (0 = I, 3 = IV, 4 = V...). Longitud BARS. */
  progression: number[]
  synth: Synth
  tracks: Record<TrackId, Track>
}
