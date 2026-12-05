import { buildPatterns, emptySteps, type Patterns } from './generate'
import { GENRES } from './genres'
import { createRng, type Rng } from './random'
import { BARS, STEPS, TRACK_IDS, type GenreId, type Song, type Step, type TrackId } from './types'

// Arreglo de canción completa: secciones (intro, build, drop, break, outro...) que activan
// capas, cambian variaciones y hacen transiciones. Todo se deriva de la semilla de la canción.

export type SectionKind = 'intro' | 'groove' | 'build' | 'drop' | 'break' | 'outro'

export interface Section {
  kind: SectionKind
  /** Compases de la sección (múltiplo de 4). */
  bars: number
  /** Canales que suenan en esta sección. */
  layers: TrackId[]
  /** 0 = el patrón editado de la canción; >0 = variación generada. */
  variation: number
  /** Grados de los 4 compases del ciclo armónico de esta sección. */
  progression: number[]
  /** Redoble de caja y corte del bombo en el último compás. */
  fill: boolean
  /** Barrido del filtro de los sintes: sube (tensión), baja (salida) o fijo. */
  sweep: 'none' | 'up' | 'down'
}

export interface Arrangement {
  /** Duración pedida en minutos (la real se ajusta a frases de 8 compases). */
  minutes: number
  sections: Section[]
}

export const MIN_MINUTES = 1
export const MAX_MINUTES = 60

export const SECTION_LABELS: Record<SectionKind, string> = {
  intro: 'Intro',
  groove: 'Groove',
  build: 'Subida',
  drop: 'Drop',
  break: 'Break',
  outro: 'Outro',
}

const DRUMS: TrackId[] = ['kick', 'clap', 'hats', 'perc']

/** Perfil de forma por género: cuánto dura cada parte y qué tan largo es el break. */
interface Shape {
  build: number[]
  drop: number[]
  brk: number[]
  groove: number[]
  /** El break mantiene la percusión (garage, dnb) o se queda solo con la armonía. */
  breakKeepsPerc: boolean
}

const CLUB: Shape = { build: [8, 8, 16], drop: [16, 32, 32], brk: [16, 16, 32], groove: [16, 32], breakKeepsPerc: false }

const SHAPES: Partial<Record<GenreId, Shape>> = {
  trance: { build: [16], drop: [32], brk: [32, 32, 16], groove: [16], breakKeepsPerc: false },
  progressive: { build: [8, 16], drop: [32], brk: [32, 16], groove: [16, 32], breakKeepsPerc: false },
  hardcore: { build: [8], drop: [16, 32], brk: [8, 16], groove: [8, 16], breakKeepsPerc: false },
  minimal: { build: [8], drop: [32, 64], brk: [8, 16], groove: [32, 64], breakKeepsPerc: true },
  techno: { build: [8, 16], drop: [32, 64], brk: [16], groove: [32, 64], breakKeepsPerc: true },
  'drum-and-bass': { build: [8, 16], drop: [32], brk: [16, 32], groove: [16], breakKeepsPerc: true },
  dubstep: { build: [8], drop: [16, 32], brk: [16], groove: [16], breakKeepsPerc: true },
  'uk-garage': { build: [8], drop: [16, 32], brk: [8, 16], groove: [16], breakKeepsPerc: true },
}

/** Compases totales para una duración en minutos, redondeados a frases de 8 compases. */
export function targetBars(bpm: number, minutes: number): number {
  const m = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, minutes))
  return Math.max(16, Math.round((m * bpm) / 4 / 8) * 8)
}

export function arrangementBars(arr: Arrangement): number {
  return arr.sections.reduce((n, s) => n + s.bars, 0)
}

export function arrangementSeconds(arr: Arrangement, bpm: number): number {
  return (arrangementBars(arr) * 4 * 60) / bpm
}

function layersFor(kind: SectionKind, shape: Shape, r: Rng): TrackId[] {
  switch (kind) {
    case 'intro':
      return ['kick', 'hats', ...(r.chance(0.6) ? (['perc'] as TrackId[]) : [])]
    case 'groove':
      return [...DRUMS, 'bass', ...(r.chance(0.5) ? (['chords'] as TrackId[]) : [])]
    case 'build':
      return ['kick', 'clap', 'hats', 'perc', 'chords', ...(r.chance(0.6) ? (['lead'] as TrackId[]) : [])]
    case 'drop':
      return [...TRACK_IDS]
    case 'break':
      return ['chords', 'lead', ...(shape.breakKeepsPerc ? (['hats', 'perc'] as TrackId[]) : [])]
    case 'outro':
      return ['kick', 'clap', 'hats', 'perc', ...(r.chance(0.5) ? (['bass'] as TrackId[]) : [])]
  }
}

/**
 * Arreglo procedural para la canción y la duración pedida. Misma canción y duración,
 * mismo arreglo. Estructura: intro → (groove) → subida → drop → break → … → outro.
 */
export function generateArrangement(song: Song, minutes: number): Arrangement {
  const info = GENRES[song.genre]
  const shape = SHAPES[song.genre] ?? CLUB
  const r = createRng((song.seed ^ 0x5bd1e995) + Math.round(minutes * 1000))
  const total = targetBars(song.bpm, minutes)
  const base = song.progression.slice(0, BARS)
  const altProgression = () => [...r.pick(info.progressions)].slice(0, BARS)
  const sections: Section[] = []
  const add = (kind: SectionKind, bars: number, extra: Partial<Section> = {}) =>
    sections.push({ kind, bars, layers: layersFor(kind, shape, r), variation: 0, progression: base, fill: false, sweep: 'none', ...extra })

  if (total <= 48) {
    // Canción corta: intro, drop y salida.
    const edge = total >= 32 ? 8 : 4
    add('intro', edge, { fill: true, sweep: 'up' })
    add('drop', total - edge * 2)
    add('outro', edge, { sweep: 'down' })
    return { minutes, sections }
  }

  const outro = total >= 128 ? 16 : 8
  add('intro', total >= 128 ? 16 : 8)
  let cycle = 0
  const minBuild = Math.min(...shape.build)
  const minDrop = Math.min(...shape.drop)
  // Ciclos (groove) → subida → drop → (groove) → break mientras quepan antes del outro.
  // Un break siempre deja sitio para la subida y el drop que lo siguen.
  while (true) {
    const used = sections.reduce((n, s) => n + s.bars, 0)
    const left = total - used - outro
    if (cycle === 0 && left >= minBuild + minDrop + 48 && r.chance(0.7)) add('groove', r.pick(shape.groove))
    const room = total - sections.reduce((n, s) => n + s.bars, 0) - outro
    const builds = shape.build.filter((b) => b + minDrop <= room)
    if (!builds.length) {
      if (cycle === 0 && room >= 16) {
        // Canción corta: subida y drop con lo que quede.
        add('build', 8, { fill: true, sweep: 'up' })
        add('drop', room - 8)
      }
      break
    }
    const build = r.pick(builds)
    const drops = shape.drop.filter((d) => build + d <= room)
    add('build', build, { fill: true, sweep: 'up', variation: cycle > 0 ? cycle * 2 : 0 })
    add('drop', r.pick(drops), { variation: cycle === 0 ? 0 : cycle * 2, fill: r.chance(0.3) })
    const after = () => total - sections.reduce((n, s) => n + s.bars, 0) - outro
    const brk = r.pick(shape.brk)
    if (cycle > 0 && after() >= shape.groove[0] + brk + minBuild + minDrop && r.chance(0.4)) {
      add('groove', shape.groove[0], { variation: cycle * 2 + 1 })
    }
    if (after() >= brk + minBuild + minDrop) {
      add('break', brk, { progression: r.chance(0.55) ? altProgression() : base, sweep: 'up', variation: cycle * 2 + 1 })
    }
    cycle++
  }

  add('outro', outro, { sweep: 'down' })
  fit(sections, total)
  return { minutes, sections }
}

/** Ajusta los compases sobrantes o faltantes alargando o acortando drops y grooves. */
function fit(sections: Section[], total: number) {
  let diff = total - sections.reduce((n, s) => n + s.bars, 0)
  const flexible = sections.filter((s) => s.kind === 'drop' || s.kind === 'groove')
  let i = 0
  let guard = 0
  while (diff !== 0 && flexible.length && guard++ < 10000) {
    const s = flexible[i % flexible.length]
    const delta = diff > 0 ? Math.min(8, diff) : Math.max(-8, diff)
    if (s.bars + delta >= 8) {
      s.bars += delta
      diff -= delta
    }
    i++
    if (i > flexible.length * 4 && diff < 0 && flexible.every((f) => f.bars <= 8)) break
  }
  if (diff !== 0) sections[sections.length - 1].bars = Math.max(4, sections[sections.length - 1].bars + diff)
}

export interface SectionPosition {
  index: number
  section: Section
  /** Compás de inicio de la sección dentro de la canción. */
  startBar: number
}

/** Tabla de inicio de cada sección. */
export function sectionStarts(arr: Arrangement): SectionPosition[] {
  let bar = 0
  return arr.sections.map((section, index) => {
    const pos = { index, section, startBar: bar }
    bar += section.bars
    return pos
  })
}

/** Sección en la que cae un compás (o null si se pasa del final). */
export function sectionAt(starts: SectionPosition[], bar: number): SectionPosition | null {
  let lo = 0
  let hi = starts.length - 1
  if (hi < 0) return null
  const last = starts[hi]
  if (bar >= last.startBar + last.section.bars || bar < 0) return null
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid].startBar <= bar) lo = mid
    else hi = mid - 1
  }
  return starts[lo]
}

const variantCache = new Map<string, Patterns>()

/**
 * Patrones de una variación. La 0 es el patrón editado por el usuario. Las demás regeneran
 * hats, percusión y lead (y a veces bajo y acordes) conservando bombo y caja, la identidad del tema.
 */
export function variationPatterns(song: Song, variation: number): Record<TrackId, Step[]> {
  const base = Object.fromEntries(TRACK_IDS.map((id) => [id, song.tracks[id].steps])) as Record<TrackId, Step[]>
  if (variation <= 0) return base
  const key = `${song.genre}:${song.seed}:${variation}`
  let gen = variantCache.get(key)
  if (!gen) {
    gen = buildPatterns(song.genre, createRng(song.seed * 7919 + variation * 104729))
    if (variantCache.size > 256) variantCache.clear()
    variantCache.set(key, gen)
  }
  const pick = (id: TrackId) => (gen[id].some((s) => s.on) ? gen[id] : base[id])
  return {
    ...base,
    hats: pick('hats'),
    perc: pick('perc'),
    lead: variation % 3 === 0 ? base.lead : pick('lead'),
    bass: variation % 2 === 0 ? pick('bass') : base.bass,
    chords: variation % 4 === 1 ? pick('chords') : base.chords,
  }
}

/** Redoble de caja para el último compás de una sección: corcheas y luego semicorcheas. */
export function fillSteps(): Step[] {
  return emptySteps().map((_, i) => ({ on: i < 8 ? i % 2 === 0 : true, accent: i >= 12, slide: false, degree: 0 }))
}

/** Lista legible para mostrar o depurar: "Intro 16 · Drop 32 · …". */
export function describeArrangement(arr: Arrangement): string {
  return arr.sections.map((s) => `${SECTION_LABELS[s.kind]} ${s.bars}`).join(' · ')
}

export const STEPS_PER_BAR = STEPS
