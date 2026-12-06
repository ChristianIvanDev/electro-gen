import type { ChordSize, GenreId, ScaleId, Synth } from './types'

export interface GenreInfo {
  id: GenreId
  name: string
  /** Frase corta para la interfaz: lo que define el género. */
  tagline: string
  /** Artistas y temas de referencia (para orientar al oído, no se copian). */
  references: string[]
  /** Rango de BPM típico [mín, máx]. El generador elige dentro de él. */
  bpm: [number, number]
  swing: number
  scales: ScaleId[]
  chordSize: ChordSize
  /** Progresiones posibles: grado de la escala por compás (4 compases). */
  progressions: number[][]
  /** Tónicas posibles (MIDI, octava 2-3). */
  roots: number[]
  /** Sonido y mezcla por defecto del género (paleta moderna). */
  synth: Synth
  /** Misma base con la paleta clásica de máquinas analógicas (80/90). */
  classic: Synth
  /** Color de acento para la interfaz (hex). */
  color: string
}

const base: Synth = {
  era: 'classic',
  cutoff: 2200,
  resonance: 2,
  bassWave: 'sawtooth',
  kickDrive: 0.1,
  kickTune: 50,
  kickDecay: 0.45,
  drumKit: '909',
  clapSound: 'clap',
  percSound: 'shaker',
  bassSound: 'sub',
  chordSound: 'juno',
  leadSound: 'pluck',
  chordGate: 1,
  reverb: 0.25,
  delay: 0.15,
  sidechain: 0.3,
}

export const GENRES: Record<GenreId, GenreInfo> = {
  house: {
    id: 'house',
    name: 'House',
    tagline: 'Bombo a negras, hat abierto a contratiempo, bajo sincopado con saltos de octava y stabs a contratiempo',
    references: ['Robin S – Show Me Love', 'Frankie Knuckles', 'Crystal Waters – Gypsy Woman'],
    bpm: [123, 126],
    swing: 0.06,
    scales: ['minor', 'dorian'],
    chordSize: 4,
    progressions: [
      [0, 5, 3, 4],
      [0, 3, 5, 4],
      [0, 0, 3, 3],
    ],
    roots: [45, 46, 48, 43],
    classic: { ...base, bassSound: 'organ', chordSound: 'piano', leadSound: 'pluck', chordGate: 1.5, sidechain: 0.4, kickTune: 52, kickDecay: 0.42 },
    synth: { ...{ ...base, bassSound: 'organ', chordSound: 'piano', leadSound: 'pluck', chordGate: 1.5, sidechain: 0.4, kickTune: 52, kickDecay: 0.42 }, era: 'modern', drumKit: 'modern', bassSound: 'fm', chordSound: 'grand', leadSound: 'pluck', chordGate: 1.25, sidechain: 0.5, percSound: 'triangle' },
    color: '#fbbf24',
  },
  'deep-house': {
    id: 'deep-house',
    name: 'Deep House',
    tagline: 'Pads de 9ª, sub-bajo sincopado, hats con shuffle y mucho espacio',
    references: ['Larry Heard – Can You Feel It', 'Kerri Chandler – Rain', 'Moodymann'],
    bpm: [120, 123],
    swing: 0.18,
    scales: ['dorian', 'minor'],
    chordSize: 5,
    progressions: [
      [0, 3, 0, 3],
      [0, 5, 3, 4],
      [1, 4, 0, 0],
    ],
    roots: [45, 43, 41, 46],
    classic: { ...base, cutoff: 1300, resonance: 1.4, bassSound: 'sub', chordSound: 'juno', leadSound: 'sine', chordGate: 8, reverb: 0.45, delay: 0.22, sidechain: 0.25, kickTune: 48, kickDecay: 0.5, percSound: 'conga' },
    synth: { ...{ ...base, cutoff: 1300, resonance: 1.4, bassSound: 'sub', chordSound: 'juno', leadSound: 'sine', chordGate: 8, reverb: 0.45, delay: 0.22, sidechain: 0.25, kickTune: 48, kickDecay: 0.5, percSound: 'conga' }, era: 'modern', drumKit: 'modern', bassSound: 'sub', chordSound: 'vibes', leadSound: 'sine', percSound: 'bongo' },
    color: '#38bdf8',
  },
  'tech-house': {
    id: 'tech-house',
    name: 'Tech House',
    tagline: 'Bajo rodante entre bombos, groove percusivo y bombeo marcado',
    references: ['Fisher – Losing It', 'Chris Lake – Turn Off The Lights', 'Green Velvet – La La Land'],
    bpm: [124, 127],
    swing: 0.08,
    scales: ['minor', 'phrygian'],
    chordSize: 3,
    progressions: [
      [0, 0, 0, 0],
      [0, 0, 5, 6],
    ],
    roots: [41, 43, 45],
    classic: { ...base, cutoff: 1700, resonance: 6, bassSound: 'rolling', chordSound: 'dubstab', leadSound: 'pluck', chordGate: 0.75, reverb: 0.2, delay: 0.3, sidechain: 0.55, kickTune: 54, kickDecay: 0.35, kickDrive: 0.25, percSound: 'shaker' },
    synth: { ...{ ...base, cutoff: 1700, resonance: 6, bassSound: 'rolling', chordSound: 'dubstab', leadSound: 'pluck', chordGate: 0.75, reverb: 0.2, delay: 0.3, sidechain: 0.55, kickTune: 54, kickDecay: 0.35, kickDrive: 0.25, percSound: 'shaker' }, era: 'modern', drumKit: 'modern', bassSound: 'fm', chordSound: 'vocal', leadSound: 'pluck', chordGate: 0.75 },
    color: '#f97316',
  },
  acid: {
    id: 'acid',
    name: 'Acid',
    tagline: 'TB-303 cruda: acentos, slides, saltos de octava y resonancia al límite',
    references: ['Phuture – Acid Tracks', 'Hardfloor – Acperience 1', 'DJ Pierre'],
    bpm: [128, 132],
    swing: 0.04,
    scales: ['minor', 'phrygian'],
    chordSize: 3,
    progressions: [
      [0, 0, 0, 0],
      [0, 0, 5, 6],
      [0, 0, 1, 0],
    ],
    roots: [45, 43, 40, 41],
    classic: { ...base, cutoff: 650, resonance: 17, bassSound: 'acid303', chordSound: 'dubstab', leadSound: 'acid', chordGate: 1, reverb: 0.15, delay: 0.25, sidechain: 0.1, kickDrive: 0.3, percSound: 'cowbell' },
    synth: { ...{ ...base, cutoff: 650, resonance: 17, bassSound: 'acid303', chordSound: 'dubstab', leadSound: 'acid', chordGate: 1, reverb: 0.15, delay: 0.25, sidechain: 0.1, kickDrive: 0.3, percSound: 'cowbell' }, era: 'modern', drumKit: 'modern', kickDrive: 0.35 },
    color: '#a3e635',
  },
  techno: {
    id: 'techno',
    name: 'Techno',
    tagline: 'Bombo profundo con rumble, hats 909 en semicorcheas y stab dub con delay',
    references: ['Jeff Mills – The Bells', 'Robert Hood', 'Amelie Lens'],
    bpm: [128, 134],
    swing: 0.02,
    scales: ['minor', 'phrygian'],
    chordSize: 3,
    progressions: [
      [0, 0, 0, 0],
      [0, 0, 1, 0],
    ],
    roots: [43, 45, 41],
    classic: { ...base, cutoff: 1500, resonance: 7, bassSound: 'rumble', chordSound: 'dubstab', leadSound: 'acid', chordGate: 0.75, reverb: 0.35, delay: 0.45, sidechain: 0.2, kickTune: 46, kickDecay: 0.6, kickDrive: 0.4, percSound: 'rim' },
    synth: { ...{ ...base, cutoff: 1500, resonance: 7, bassSound: 'rumble', chordSound: 'dubstab', leadSound: 'acid', chordGate: 0.75, reverb: 0.35, delay: 0.45, sidechain: 0.2, kickTune: 46, kickDecay: 0.6, kickDrive: 0.4, percSound: 'rim' }, era: 'modern', drumKit: 'modern', kickDrive: 0.5 },
    color: '#2dd4bf',
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    tagline: 'Casi nada: clicks, rimshots, bajo seco y pequeños blips con delay',
    references: ['Plastikman – Spastik', 'Ricardo Villalobos', 'Richie Hawtin'],
    bpm: [123, 127],
    swing: 0.12,
    scales: ['minor', 'dorian'],
    chordSize: 3,
    progressions: [
      [0, 0, 0, 0],
      [0, 0, 3, 0],
    ],
    roots: [43, 45, 48],
    classic: { ...base, cutoff: 1100, resonance: 4, bassSound: 'sub', chordSound: 'pluck', leadSound: 'bell', clapSound: 'rim', chordGate: 0.5, reverb: 0.3, delay: 0.4, sidechain: 0.15, kickTune: 55, kickDecay: 0.25, percSound: 'rim' },
    synth: { ...{ ...base, cutoff: 1100, resonance: 4, bassSound: 'sub', chordSound: 'pluck', leadSound: 'bell', clapSound: 'rim', chordGate: 0.5, reverb: 0.3, delay: 0.4, sidechain: 0.15, kickTune: 55, kickDecay: 0.25, percSound: 'rim' }, era: 'modern', drumKit: 'modern', chordSound: 'futurepluck', percSound: 'woodblock' },
    color: '#e5e7eb',
  },
  trance: {
    id: 'trance',
    name: 'Trance',
    tagline: 'Supersaws épicos, bajo rodante a semicorcheas, arpegios y bombeo fuerte',
    references: ['Paul van Dyk – For An Angel', 'Armin van Buuren', 'Tiësto – Adagio for Strings'],
    bpm: [136, 140],
    swing: 0,
    scales: ['minor'],
    chordSize: 3,
    progressions: [
      [0, 5, 2, 6],
      [0, 5, 3, 4],
      [5, 3, 0, 4],
    ],
    roots: [45, 46, 44],
    classic: { ...base, cutoff: 3200, resonance: 2.5, bassSound: 'rolling', chordSound: 'supersaw', leadSound: 'supersaw', chordGate: 16, reverb: 0.5, delay: 0.3, sidechain: 0.75, kickTune: 50, kickDecay: 0.3, kickDrive: 0.15 },
    synth: { ...{ ...base, cutoff: 3200, resonance: 2.5, bassSound: 'rolling', chordSound: 'supersaw', leadSound: 'supersaw', chordGate: 16, reverb: 0.5, delay: 0.3, sidechain: 0.75, kickTune: 50, kickDecay: 0.3, kickDrive: 0.15 }, era: 'modern', drumKit: 'modern', chordSound: 'strings', leadSound: 'supersaw' },
    color: '#c084fc',
  },
  progressive: {
    id: 'progressive',
    name: 'Progressive',
    tagline: 'Plucks melódicos, arpegios que evolucionan y bajo a corcheas',
    references: ['Eric Prydz – Opus', 'deadmau5 – Strobe', 'Lane 8'],
    bpm: [122, 128],
    swing: 0,
    scales: ['minor', 'dorian'],
    chordSize: 4,
    progressions: [
      [0, 5, 3, 4],
      [0, 2, 5, 4],
    ],
    roots: [45, 47, 43],
    classic: { ...base, cutoff: 2600, resonance: 3, bassSound: 'rolling', chordSound: 'pluck', leadSound: 'pluck', chordGate: 1, reverb: 0.45, delay: 0.4, sidechain: 0.55, kickDecay: 0.35 },
    synth: { ...{ ...base, cutoff: 2600, resonance: 3, bassSound: 'rolling', chordSound: 'pluck', leadSound: 'pluck', chordGate: 1, reverb: 0.45, delay: 0.4, sidechain: 0.55, kickDecay: 0.35 }, era: 'modern', drumKit: 'modern', chordSound: 'futurepluck', leadSound: 'marimba' },
    color: '#60a5fa',
  },
  hardcore: {
    id: 'hardcore',
    name: 'Hardcore',
    tagline: 'Bombo gabber distorsionado a 170+ BPM y riffs rave',
    references: ['Angerfist', 'Neophyte', 'Thunderdome'],
    bpm: [170, 180],
    swing: 0,
    scales: ['harmonicMinor', 'minor'],
    chordSize: 3,
    progressions: [
      [0, 5, 3, 4],
      [0, 0, 5, 4],
      [0, 3, 4, 4],
    ],
    roots: [45, 47, 43],
    classic: { ...base, cutoff: 3500, resonance: 3, drumKit: 'gabber', bassSound: 'reese', chordSound: 'hoover', leadSound: 'hoover', chordGate: 1, reverb: 0.2, delay: 0.1, sidechain: 0.35, kickTune: 56, kickDecay: 0.38, kickDrive: 0.9 },
    synth: { ...{ ...base, cutoff: 3500, resonance: 3, drumKit: 'gabber', bassSound: 'reese', chordSound: 'hoover', leadSound: 'hoover', chordGate: 1, reverb: 0.2, delay: 0.1, sidechain: 0.35, kickTune: 56, kickDecay: 0.38, kickDrive: 0.9 }, era: 'modern', chordSound: 'supersaw', leadSound: 'supersaw' },
    color: '#fb7185',
  },
  'jazz-house': {
    id: 'jazz-house',
    name: 'Jazz House',
    tagline: 'Rhodes con acordes de 7ª y 9ª, ii-V-I, bajo caminante y swing',
    references: ['St Germain – Rose Rouge', 'Masters At Work', 'Kerri Chandler – Bar A Thym'],
    bpm: [118, 122],
    swing: 0.32,
    scales: ['major', 'dorian'],
    chordSize: 5,
    progressions: [
      [1, 4, 0, 5],
      [1, 4, 0, 0],
      [0, 5, 1, 4],
    ],
    roots: [48, 46, 45, 43],
    classic: { ...base, cutoff: 2400, resonance: 1.2, drumKit: '808', bassSound: 'sub', chordSound: 'rhodes', leadSound: 'bell', chordGate: 3, reverb: 0.35, delay: 0.18, sidechain: 0.12, kickTune: 50, kickDecay: 0.45, percSound: 'conga' },
    synth: { ...{ ...base, cutoff: 2400, resonance: 1.2, drumKit: '808', bassSound: 'sub', chordSound: 'rhodes', leadSound: 'bell', chordGate: 3, reverb: 0.35, delay: 0.18, sidechain: 0.12, kickTune: 50, kickDecay: 0.45, percSound: 'conga' }, era: 'modern', drumKit: 'modern', bassSound: 'upright', chordSound: 'grand', leadSound: 'sax' },
    color: '#a78bfa',
  },
  'drum-and-bass': {
    id: 'drum-and-bass',
    name: 'Drum & Bass',
    tagline: 'Breakbeat a 174 BPM, caja en 2 y 4 y reese bass gruñón',
    references: ['Goldie – Inner City Life', 'Pendulum – Tarantula', 'Noisia'],
    bpm: [172, 176],
    swing: 0.04,
    scales: ['minor', 'phrygian'],
    chordSize: 4,
    progressions: [
      [0, 0, 5, 5],
      [0, 5, 3, 4],
    ],
    roots: [41, 43, 45],
    classic: { ...base, cutoff: 1600, resonance: 3, clapSound: 'snare', bassSound: 'reese', chordSound: 'juno', leadSound: 'sine', chordGate: 12, reverb: 0.35, delay: 0.2, sidechain: 0.2, kickTune: 52, kickDecay: 0.32, kickDrive: 0.2 },
    synth: { ...{ ...base, cutoff: 1600, resonance: 3, clapSound: 'snare', bassSound: 'reese', chordSound: 'juno', leadSound: 'sine', chordGate: 12, reverb: 0.35, delay: 0.2, sidechain: 0.2, kickTune: 52, kickDecay: 0.32, kickDrive: 0.2 }, era: 'modern', drumKit: 'modern', bassSound: 'growl', chordSound: 'widepad' },
    color: '#facc15',
  },
  'uk-garage': {
    id: 'uk-garage',
    name: 'UK Garage',
    tagline: '2-step: bombo saltado, shuffle extremo y bajo de órgano troceado',
    references: ['MJ Cole – Sincere', 'Artful Dodger – Re-Rewind', 'Todd Edwards'],
    bpm: [130, 134],
    swing: 0.38,
    scales: ['minor', 'dorian'],
    chordSize: 5,
    progressions: [
      [0, 3, 5, 4],
      [1, 4, 0, 5],
    ],
    roots: [45, 46, 43],
    classic: { ...base, cutoff: 1900, resonance: 2, bassSound: 'organ', chordSound: 'organ', leadSound: 'pluck', chordGate: 0.75, reverb: 0.3, delay: 0.2, sidechain: 0.3, kickTune: 52, kickDecay: 0.32, percSound: 'rim' },
    synth: { ...{ ...base, cutoff: 1900, resonance: 2, bassSound: 'organ', chordSound: 'organ', leadSound: 'pluck', chordGate: 0.75, reverb: 0.3, delay: 0.2, sidechain: 0.3, kickTune: 52, kickDecay: 0.32, percSound: 'rim' }, era: 'modern', drumKit: 'modern', chordSound: 'brass', percSound: 'tambourine' },
    color: '#34d399',
  },
  dubstep: {
    id: 'dubstep',
    name: 'Dubstep',
    tagline: 'Medio tiempo a 140, caja en el 3 y wobble bass con LFO',
    references: ['Skream – Midnight Request Line', 'Benga – Night', 'Burial'],
    bpm: [138, 142],
    swing: 0.06,
    scales: ['phrygian', 'minor'],
    chordSize: 3,
    progressions: [
      [0, 0, 1, 0],
      [0, 0, 5, 6],
    ],
    roots: [40, 41, 43],
    classic: { ...base, cutoff: 1400, resonance: 6, clapSound: 'snare', bassSound: 'wobble', chordSound: 'juno', leadSound: 'sine', chordGate: 10, reverb: 0.45, delay: 0.25, sidechain: 0.15, kickTune: 48, kickDecay: 0.5 },
    synth: { ...{ ...base, cutoff: 1400, resonance: 6, clapSound: 'snare', bassSound: 'wobble', chordSound: 'juno', leadSound: 'sine', chordGate: 10, reverb: 0.45, delay: 0.25, sidechain: 0.15, kickTune: 48, kickDecay: 0.5 }, era: 'modern', drumKit: 'modern', chordSound: 'widepad' },
    color: '#818cf8',
  },
}

export const GENRE_IDS = Object.keys(GENRES) as GenreId[]
