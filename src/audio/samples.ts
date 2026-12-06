/**
 * Grabaciones reales (CC0, Versilian Community Sample Library) para que la percusión,
 * las palmas, los platillos y el piano suenen a instrumentos de verdad. Se cargan una vez
 * y se reutilizan en el contexto en vivo y en los renders offline.
 */

const GROUPS = {
  clap: ['clap1', 'clap2', 'clap3', 'clap4'],
  hatClosed: ['hat-c1', 'hat-c2', 'hat-c3', 'hat-c4'],
  hatOpen: ['hat-o1', 'hat-o2'],
  shaker: ['shaker1', 'shaker2', 'shaker3', 'shaker4'],
  conga: ['conga-low', 'conga-mid', 'conga-hi'],
  cowbell: ['cowbell'],
  tambourine: ['tamb1', 'tamb2'],
  snare: ['snare1', 'snare2', 'snare3'],
  crash: ['crash'],
  piano: ['piano-48', 'piano-52', 'piano-56', 'piano-60', 'piano-64', 'piano-68', 'piano-72'],
  vibes: ['vibes-48', 'vibes-52', 'vibes-55', 'vibes-59', 'vibes-62', 'vibes-65', 'vibes-69', 'vibes-72'],
  marimba: ['marimba-53', 'marimba-60', 'marimba-67', 'marimba-71', 'marimba-77', 'marimba-84'],
  sax: ['sax-58', 'sax-60', 'sax-64', 'sax-66', 'sax-70', 'sax-72', 'sax-76'],
  tom: ['tom-low', 'tom-mid', 'tom-high'],
  bongo: ['bongo-low', 'bongo-high', 'bongo-mute'],
  clave: ['clave1', 'clave2'],
  woodblock: ['woodblock'],
  triangle: ['triangle'],
  upright: ['ubass-28', 'ubass-31', 'ubass-34', 'ubass-38', 'ubass-42', 'ubass-45', 'ubass-49'],
  strings: ['strings-48', 'strings-52', 'strings-55', 'strings-59', 'strings-62', 'strings-66', 'strings-69', 'strings-72', 'strings-76', 'strings-79'],
  trombone: ['brass-tbn-41', 'brass-tbn-46', 'brass-tbn-53', 'brass-tbn-58', 'brass-tbn-62'],
  pianoSoft: ['piano-s-48', 'piano-s-52', 'piano-s-56', 'piano-s-60', 'piano-s-64', 'piano-s-68', 'piano-s-72'],
  vibesSoft: ['vibes-s-48', 'vibes-s-52', 'vibes-s-55', 'vibes-s-59', 'vibes-s-62', 'vibes-s-65', 'vibes-s-69', 'vibes-s-72'],
  saxSoft: ['sax-s-58', 'sax-s-60', 'sax-s-64', 'sax-s-66', 'sax-s-70', 'sax-s-72', 'sax-s-76'],
  stringsSoft: ['strings-s-48', 'strings-s-52', 'strings-s-55', 'strings-s-59', 'strings-s-62', 'strings-s-66', 'strings-s-69', 'strings-s-72', 'strings-s-76', 'strings-s-79'],
  uprightB: ['ubass-b-28', 'ubass-b-31', 'ubass-b-34', 'ubass-b-38', 'ubass-b-42', 'ubass-b-45', 'ubass-b-49'],
  tromboneB: ['brass-tbn-b-41', 'brass-tbn-b-46', 'brass-tbn-b-53', 'brass-tbn-b-58', 'brass-tbn-b-62'],
  trumpetB: ['brass-tpt-b-53', 'brass-tpt-b-57', 'brass-tpt-b-60', 'brass-tpt-b-63', 'brass-tpt-b-65', 'brass-tpt-b-67', 'brass-tpt-b-70', 'brass-tpt-b-74', 'brass-tpt-b-77', 'brass-tpt-b-81', 'brass-tpt-b-84'],
  trumpet: ['brass-tpt-53', 'brass-tpt-57', 'brass-tpt-60', 'brass-tpt-63', 'brass-tpt-65', 'brass-tpt-67', 'brass-tpt-70', 'brass-tpt-74', 'brass-tpt-77', 'brass-tpt-81', 'brass-tpt-84'],
} as const

export type SampleGroup = keyof typeof GROUPS

/** Instrumentos afinados: nota MIDI de cada muestra, en el mismo orden que GROUPS. */
export const PITCHED = {
  piano: [48, 52, 56, 60, 64, 68, 72],
  vibes: [48, 52, 55, 59, 62, 65, 69, 72],
  marimba: [53, 60, 67, 71, 77, 84],
  sax: [58, 60, 64, 66, 70, 72, 76],
  upright: [28, 31, 34, 38, 42, 45, 49],
  strings: [48, 52, 55, 59, 62, 66, 69, 72, 76, 79],
  trombone: [41, 46, 53, 58, 62],
  trumpet: [53, 57, 60, 63, 65, 67, 70, 74, 77, 81, 84],
  pianoSoft: [48, 52, 56, 60, 64, 68, 72],
  vibesSoft: [48, 52, 55, 59, 62, 65, 69, 72],
  saxSoft: [58, 60, 64, 66, 70, 72, 76],
  stringsSoft: [48, 52, 55, 59, 62, 66, 69, 72, 76, 79],
  uprightB: [28, 31, 34, 38, 42, 45, 49],
  tromboneB: [41, 46, 53, 58, 62],
  trumpetB: [53, 57, 60, 63, 65, 67, 70, 74, 77, 81, 84],
} as const

export type PitchedGroup = keyof typeof PITCHED

/**
 * Índice de la muestra disponible más cercana a `midi` y la velocidad de reproducción que la
 * afina (2^(semitonos/12)). Función pura: `available[i]` dice si la muestra i se cargó.
 */
export function nearestPitched(notes: readonly number[], available: readonly boolean[], midi: number): { index: number; rate: number } | null {
  let best = -1
  for (let i = 0; i < notes.length; i++) {
    if (!available[i]) continue
    if (best < 0 || Math.abs(notes[i] - midi) < Math.abs(notes[best] - midi)) best = i
  }
  if (best < 0) return null
  return { index: best, rate: Math.pow(2, (midi - notes[best]) / 12) }
}

let bank: Map<string, AudioBuffer> | null = null
let loading: Promise<boolean> | null = null
let failedAt = 0

/** Carga todas las muestras. Devuelve false si falla (el motor sigue con síntesis). */
export function loadSamples(): Promise<boolean> {
  if (bank) return Promise.resolve(true)
  // Tras un fallo total no se reintenta en cada bloque del render: espera 30 s.
  if (!loading && Date.now() - failedAt < 30000) return Promise.resolve(false)
  if (!loading) {
    loading = (async () => {
      try {
        // Un contexto offline mínimo basta para decodificar; los AudioBuffer sirven en cualquier contexto.
        const decoder = new OfflineAudioContext(1, 1, 44100)
        const names = Object.values(GROUPS).flat()
        const base = import.meta.env.BASE_URL
        // Cada archivo por separado: si falla uno, los demás se usan y ese sonido sigue sintetizado.
        const results = await Promise.allSettled(
          names.map(async (name) => {
            const res = await fetch(`${base}samples/${name}.wav`)
            if (!res.ok) throw new Error(`No se pudo cargar ${name}`)
            return [name, await decoder.decodeAudioData(await res.arrayBuffer())] as const
          }),
        )
        const entries = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
        if (!entries.length) throw new Error('Sin muestras')
        bank = new Map(entries)
        return true
      } catch {
        loading = null
        failedAt = Date.now()
        return false
      }
    })()
  }
  return loading
}

export function samplesReady(): boolean {
  return bank !== null
}

/** Una toma del grupo elegida con `random` en [0, 1) (varias tomas: los golpes no suenan clonados). */
export function nextSample(group: SampleGroup, random: number): AudioBuffer | null {
  if (!bank) return null
  const list = GROUPS[group].filter((name) => bank!.has(name))
  if (!list.length) return null
  return bank.get(list[Math.floor(random * list.length) % list.length]) ?? null
}

/** Muestra concreta del grupo por índice (congas: grave, media, aguda). */
export function sampleAt(group: SampleGroup, index: number): AudioBuffer | null {
  if (!bank) return null
  const list = GROUPS[group]
  return bank.get(list[((index % list.length) + list.length) % list.length]) ?? null
}

/** Capa suave (para golpes flojos) y segunda toma (alterna para que las notas repetidas no suenen clonadas). */
const VARIANTS: Partial<Record<PitchedGroup, { soft?: PitchedGroup; alt?: PitchedGroup }>> = {
  piano: { soft: 'pianoSoft' },
  vibes: { soft: 'vibesSoft' },
  sax: { soft: 'saxSoft' },
  strings: { soft: 'stringsSoft' },
  upright: { alt: 'uprightB' },
  trombone: { alt: 'tromboneB' },
  trumpet: { alt: 'trumpetB' },
}

/** Por debajo de esta velocidad (0..1) se usa la capa suave: el motor manda 0.72 sin acento y 0.9+ con acento. */
export const SOFT_VELOCITY = 0.8

function nearestIn(group: PitchedGroup, midi: number): { buffer: AudioBuffer; rate: number } | null {
  if (!bank) return null
  const names = GROUPS[group]
  const hit = nearestPitched(PITCHED[group], names.map((n) => bank!.has(n)), midi)
  return hit ? { buffer: bank.get(names[hit.index])!, rate: hit.rate } : null
}

/** Variante que toca: capa suave si `vel` es baja, segunda toma si `random` >= 0.5, si no la principal. */
export function pickVariant(group: PitchedGroup, vel: number, random: number): PitchedGroup {
  const v = VARIANTS[group]
  if (v?.soft && vel < SOFT_VELOCITY) return v.soft
  if (v?.alt && random >= 0.5) return v.alt
  return group
}

/**
 * Muestra más cercana de un instrumento afinado y la velocidad para afinarla. Con `vel` y
 * `random` (determinista, p. ej. `hitRandom`) elige capa suave o segunda toma; si esa variante
 * no cargó, usa la principal.
 */
export function pitchedSample(group: PitchedGroup, midi: number, vel = 1, random = 0): { buffer: AudioBuffer; rate: number } | null {
  const variant = pickVariant(group, vel, random)
  return (variant !== group ? nearestIn(variant, midi) : null) ?? nearestIn(group, midi)
}

/** Muestra de piano más cercana a la nota y la velocidad de reproducción para afinarla. */
export function pianoSample(midi: number): { buffer: AudioBuffer; rate: number } | null {
  return pitchedSample('piano', midi)
}
