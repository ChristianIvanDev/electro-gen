import { GENRES } from './genres'
import { createRng, type Rng } from './random'
import { BARS, STEPS, TRACK_IDS, type GenreId, type Song, type SoundEra, type Step, type Synth, type Track, type TrackId } from './types'

export function emptyStep(): Step {
  return { on: false, accent: false, slide: false, degree: 0 }
}

export function emptySteps(): Step[] {
  return Array.from({ length: STEPS }, emptyStep)
}

type Deg = number | ((pos: number, n: number) => number)

/** Pasos encendidos en las posiciones dadas. */
function hits(positions: number[], degree: Deg = 0, accent: number[] = [], slide: number[] = []): Step[] {
  const steps = emptySteps()
  ;[...new Set(positions)]
    .filter((p) => p >= 0 && p < STEPS)
    .sort((a, b) => a - b)
    .forEach((p, n) => {
      steps[p] = {
        on: true,
        accent: accent.includes(p),
        slide: slide.includes(p),
        degree: typeof degree === 'function' ? degree(p, n) : degree,
      }
    })
  return steps
}

const FOUR = [0, 4, 8, 12]
const BACKBEAT = [4, 12]
const OFFBEATS = [2, 6, 10, 14]
const ALL = Array.from({ length: STEPS }, (_, i) => i)
/** Semicorcheas que no caen en el bombo (bajo rodante de trance/tech house). */
const BETWEEN_KICKS = ALL.filter((i) => i % 4 !== 0)

export type Patterns = Record<TrackId, Step[]>

/** Hats: abiertos en `open`, cerrados con densidad `density` (pares más probables). */
function hats(r: Rng, density: number, open: number[] = OFFBEATS): Step[] {
  return ALL.map((i) => {
    if (open.includes(i)) return { on: true, accent: false, slide: false, degree: 1 }
    const on = r.chance(i % 2 === 0 ? density : density * 0.65)
    return { on, accent: on && i % 4 === 2, slide: false, degree: 0 }
  })
}

/** Melodía con notas de `degrees`, densidad y probabilidad de slide. */
function melody(r: Rng, density: number, degrees: number[], slideP = 0.15): Step[] {
  const steps = ALL.map((i) => {
    const on = r.chance(i % 2 === 0 ? density * 1.5 : density * 0.6)
    return on ? { on: true, accent: r.chance(0.3), slide: r.chance(slideP), degree: r.pick(degrees) } : emptyStep()
  })
  if (!steps.some((s) => s.on)) steps[0] = { on: true, accent: true, slide: false, degree: degrees[0] }
  return steps
}

/** Arpegio en semicorcheas sobre notas del acorde (trance/progressive). */
function arp(r: Rng, shape: number[], every = 1): Step[] {
  return hits(
    ALL.filter((i) => i % every === 0),
    (_, n) => shape[n % shape.length],
    ALL.filter((i) => i % 4 === 0),
  ).map((s) => ({ ...s, accent: s.accent || r.chance(0.1) }))
}

/** Línea de bajo estilo TB-303: muchos pasos, acentos, slides y saltos de octava. */
export function acidLine(r: Rng): Step[] {
  const pool = [0, 0, 0, 7, 7, 3, -7, 5, 1, 2, 10]
  const steps = ALL.map((i) => {
    const on = i === 0 || r.chance(0.78)
    if (!on) return emptyStep()
    return { on: true, accent: r.chance(0.35), slide: r.chance(0.3), degree: i === 0 ? 0 : r.pick(pool) }
  })
  ensure(steps, 'accent', 3, r)
  ensure(steps, 'slide', 3, r)
  return steps
}

function ensure(steps: Step[], key: 'accent' | 'slide', min: number, r: Rng) {
  let count = steps.filter((s) => s.on && s[key]).length
  let guard = 0
  while (count < min && guard++ < 128) {
    const i = r.int(0, STEPS - 1)
    if (steps[i].on && !steps[i][key]) {
      steps[i][key] = true
      count++
    }
  }
}

const BUILDERS: Record<GenreId, (r: Rng) => Patterns> = {
  house: (r) => {
    // Bajo de órgano estilo M1: sincopado con salto de octava.
    const bass = r.pick([
      { pos: [0, 3, 6, 10, 11, 14], deg: [0, 7, 0, 0, 7, 0] },
      { pos: [2, 6, 10, 13, 14], deg: [0, 0, 0, 7, 0] },
      { pos: [0, 3, 7, 10, 14], deg: [0, 0, 7, 0, 3] },
    ])
    const stabs = r.pick([
      [3, 6, 10],
      [0, 3, 6, 9, 12],
      [2, 6, 10, 14],
      [3, 7, 11, 14],
    ])
    return {
      kick: hits(FOUR),
      clap: hits(BACKBEAT),
      hats: hats(r, 0.45),
      perc: hits(ALL.filter((i) => i % 2 === 1 || r.chance(0.3)), 0, OFFBEATS),
      bass: hits(bass.pos, (_, n) => bass.deg[n]),
      chords: hits(stabs, 0, [stabs[0]]),
      lead: r.chance(0.5) ? melody(r, 0.12, [7, 9, 11]) : emptySteps(),
    }
  },
  'deep-house': (r) => {
    const bass = r.pick([
      { pos: [0, 3, 7, 10], deg: [0, 0, 4, 7] },
      { pos: [0, 6, 10, 13], deg: [0, 0, 4, 2] },
      { pos: [0, 3, 8, 11, 14], deg: [0, 7, 0, 4, 2] },
    ])
    return {
      kick: hits(FOUR),
      clap: hits(BACKBEAT),
      hats: hats(r, 0.3),
      perc: hits(r.pick([[3, 7, 10, 14], [2, 5, 11], [6, 9, 13, 15]]), (p) => p % 3),
      bass: hits(bass.pos, (_, n) => bass.deg[n], [], r.chance(0.5) ? [bass.pos[2]] : []),
      chords: hits(r.pick([[0], [0, 10], [0, 7]]), 0, [0]),
      lead: melody(r, 0.08, [4, 6, 7, 9], 0.3),
    }
  },
  'tech-house': (r) => {
    // Bajo rodante entre bombos con saltos: el motor del tech house.
    const shape = r.pick([
      [0, 0, 7, 0, 0, 7, 0, 3, 0, 0, 7, 5],
      [0, 7, 0, 0, 7, 0, 0, 7, 0, 3, 5, 7],
      [0, 0, 0, 7, 0, 0, 0, 10, 0, 0, 0, 7],
    ])
    return {
      kick: hits(FOUR, 0, FOUR),
      clap: hits([...BACKBEAT, ...(r.chance(0.5) ? [15] : [])]),
      hats: hats(r, 0.75),
      perc: hits(ALL.filter((i) => i % 2 === 1 || r.chance(0.25)), 0, [2, 10]),
      bass: hits(BETWEEN_KICKS.filter((_, n) => n % 3 !== 2 || r.chance(0.5)), (_, n) => shape[n % shape.length], [3, 11]),
      chords: r.chance(0.6) ? hits(r.pick([[3], [6, 14], [11]])) : emptySteps(),
      lead: emptySteps(),
    }
  },
  acid: (r) => ({
    kick: hits(FOUR),
    clap: hits(BACKBEAT),
    hats: hats(r, 0.85),
    perc: r.chance(0.4) ? hits([3, 11], 0) : emptySteps(),
    bass: acidLine(r),
    chords: emptySteps(),
    lead: emptySteps(),
  }),
  techno: (r) => ({
    kick: hits(FOUR, 0, FOUR),
    clap: r.chance(0.5) ? hits(BACKBEAT) : emptySteps(),
    hats: hats(r, 0.95, OFFBEATS),
    perc: hits(r.pick([[3, 6, 11, 14], [1, 7, 10], [3, 5, 11, 13]])),
    // Rumble: sub grave en las semicorcheas entre bombos.
    bass: hits(BETWEEN_KICKS.filter(() => r.chance(0.7)), 0),
    chords: hits(r.pick([[3], [3, 11], [6], [10]]), 0),
    lead: r.chance(0.35) ? melody(r, 0.15, [0, 7, 3], 0.4) : emptySteps(),
  }),
  minimal: (r) => ({
    kick: hits(FOUR),
    clap: hits(r.pick([[4, 12], [12], [4, 11]])),
    hats: hats(r, 0.25, r.pick([[2, 10], OFFBEATS])),
    perc: hits(ALL.filter(() => r.chance(0.28))),
    bass: hits(r.pick([[0, 3], [2, 7, 11], [0, 6, 13]]), (_, n) => [0, 7, 0][n % 3]),
    chords: r.chance(0.5) ? hits(r.pick([[7], [3, 10]])) : emptySteps(),
    lead: melody(r, 0.08, [0, 4, 7, 9], 0),
  }),
  trance: (r) => ({
    kick: hits(FOUR),
    clap: hits(BACKBEAT),
    hats: hats(r, 0.6),
    perc: hits(ALL.filter((i) => i % 2 === 1)),
    // Bajo rodante clásico: tres semicorcheas tras cada bombo.
    bass: hits(BETWEEN_KICKS, (p) => (p % 4 === 3 && r.chance(0.2) ? 7 : 0)),
    chords: hits([0], 0, [0]),
    lead: arp(r, r.pick([[0, 2, 4, 7], [0, 4, 7, 9, 7, 4], [7, 4, 2, 0], [0, 7, 4, 7, 2, 7, 4, 7]])),
  }),
  progressive: (r) => ({
    kick: hits(FOUR),
    clap: hits(BACKBEAT),
    hats: hats(r, 0.5),
    perc: hits(ALL.filter((i) => i % 2 === 1 && r.chance(0.7))),
    bass: hits(OFFBEATS.concat(r.chance(0.5) ? [7, 15] : []), 0),
    chords: hits(r.pick([[0, 3, 6, 10, 13], [0, 3, 8, 11], [2, 6, 10, 14]]), 0, [0]),
    lead: arp(r, r.pick([[0, 4, 7, 11], [7, 4, 0, 4], [0, 2, 4, 7, 9, 7]]), 2),
  }),
  hardcore: (r) => {
    const riff = r.pick([
      [0, 2, 4, 7, 4, 2, 0, 2],
      [0, 7, 4, 7, 2, 7, 4, 7],
      [7, 4, 2, 0, 2, 4, 6, 4],
    ])
    return {
      kick: hits(FOUR, 0, FOUR),
      clap: r.chance(0.5) ? hits(BACKBEAT) : emptySteps(),
      hats: hits(OFFBEATS, 1),
      perc: emptySteps(),
      bass: emptySteps(), // En gabber el bombo distorsionado ES el bajo.
      chords: hits(r.pick([[0, 3, 6], [0, 6, 8, 14], [0, 8]]), 0, [0]),
      lead: hits(ALL.filter((i) => i % 2 === 0), (_, n) => riff[n % riff.length], [0, 8]),
    }
  },
  'jazz-house': (r) => {
    const walk = r.pick([
      [0, 2, 4, 5, 7],
      [0, 4, 2, 6, 7],
      [0, 2, 3, 4, 6],
    ])
    return {
      kick: hits(FOUR),
      clap: hits([...BACKBEAT, ...(r.chance(0.5) ? [15] : [])]),
      hats: hats(r, 0.55),
      perc: hits(r.pick([[3, 7, 10, 15], [2, 6, 11, 14]]), (p) => p % 3),
      bass: hits([0, 4, 8, 12, ...(r.chance(0.7) ? [14] : [])], (_, n) => walk[n % walk.length]),
      chords: hits(r.pick([[0, 6, 10], [0, 3, 10], [2, 6, 11]]), 0, [0]),
      lead: melody(r, 0.16, [2, 4, 6, 8, 9], 0.1),
    }
  },
  'drum-and-bass': (r) => ({
    // Breakbeat: bombo en 1 y en el "y" del 3, caja en 2 y 4 con fantasmas.
    kick: hits(r.pick([[0, 10], [0, 7, 10], [0, 10, 13]])),
    clap: hits([...BACKBEAT, ...(r.chance(0.6) ? [7] : []), ...(r.chance(0.5) ? [15] : [])], 0, BACKBEAT),
    hats: hats(r, 0.8, r.chance(0.5) ? [] : [14]),
    perc: hits(ALL.filter((i) => i % 2 === 1)),
    bass: hits(r.pick([[0, 6, 10], [0, 3, 10, 14], [0, 10]]), (_, n) => [0, 0, 5, 3][n % 4], [0], [6, 3]),
    chords: hits([0], 0),
    lead: emptySteps(),
  }),
  'uk-garage': (r) => ({
    // 2-step: el bombo se salta el 2 y el 4.
    kick: hits(r.pick([[0, 10], [0, 7, 10], [0, 9]])),
    clap: hits(BACKBEAT, 0, BACKBEAT),
    hats: hats(r, 0.7, []),
    perc: hits(r.pick([[3, 11, 14], [6, 13], [3, 7, 15]])),
    bass: hits(r.pick([[0, 3, 7, 10, 14], [0, 2, 6, 10, 11]]), (_, n) => [0, 7, 0, 5, 3][n % 5], [0], [3, 10]),
    chords: hits(r.pick([[3, 10], [2, 6, 11], [0, 7, 10]]), 0, [3]),
    lead: emptySteps(),
  }),
  dubstep: (r) => ({
    // Medio tiempo: caja solo en el paso 8 (el 3 de un compás a 70).
    kick: hits(r.pick([[0], [0, 10], [0, 3]])),
    clap: hits([8], 0, [8]),
    hats: hats(r, 0.3, []),
    perc: hits(r.pick([[6, 14], [3, 11], [14]])),
    bass: hits(r.pick([[0, 6, 10], [0, 8], [0, 3, 10, 12]]), (_, n) => [0, 0, 1, -2][n % 4], [0], [0, 3]),
    chords: hits([0], 0),
    lead: emptySteps(),
  }),
}

/** Patrones de un género con un generador dado (usado para las variaciones del arreglo). */
export function buildPatterns(genre: GenreId, r: Rng): Patterns {
  return BUILDERS[genre](r)
}

/** Genera una canción completa para el género. La misma semilla da siempre el mismo resultado. */
export function generateSong(genre: GenreId, seed: number, era: SoundEra = 'modern'): Song {
  const info = GENRES[genre]
  const r = createRng(seed)
  const bpm = r.int(info.bpm[0], info.bpm[1])
  const scale = r.pick(info.scales)
  const root = r.pick(info.roots)
  const progression = [...r.pick(info.progressions)]
  const patterns = BUILDERS[genre](r)

  const tracks = Object.fromEntries(
    TRACK_IDS.map((id): [TrackId, Track] => [id, { id, steps: patterns[id], muted: false, solo: false, volume: 0 }]),
  ) as Record<TrackId, Track>

  const synth = { ...(era === 'classic' ? info.classic : info.synth) }
  if (genre === 'acid') synth.bassWave = r.pick(['sawtooth', 'sawtooth', 'square'] as const)

  return {
    version: 1,
    genre,
    seed,
    bpm,
    swing: info.swing,
    root,
    scale,
    chordSize: info.chordSize,
    progression: progression.slice(0, BARS),
    synth,
    tracks,
  }
}

/** ¿Suena este canal teniendo en cuenta mute y solo de todos los canales? */
export function isAudible(song: Song, id: TrackId): boolean {
  const anySolo = TRACK_IDS.some((t) => song.tracks[t].solo)
  const track = song.tracks[id]
  if (anySolo) return track.solo
  return !track.muted
}

/** Campos de "qué suena" que cambian al pasar de paleta moderna a clásica. */
const PALETTE_KEYS = ['era', 'drumKit', 'clapSound', 'percSound', 'bassSound', 'chordSound', 'leadSound', 'chordGate'] as const

/** Cambia la paleta de sonidos de una canción sin tocar sus patrones ni la mezcla. */
export function applyPalette(song: Song, era: SoundEra): Song {
  const preset = era === 'classic' ? GENRES[song.genre].classic : GENRES[song.genre].synth
  const synth: Synth = { ...song.synth }
  for (const key of PALETTE_KEYS) (synth as unknown as Record<string, unknown>)[key] = preset[key]
  return { ...song, synth }
}
