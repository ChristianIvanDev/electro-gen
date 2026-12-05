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
} as const

export type SampleGroup = keyof typeof GROUPS

/** Nota MIDI de cada muestra de piano, en el mismo orden que GROUPS.piano. */
const PIANO_NOTES = [48, 52, 56, 60, 64, 68, 72]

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

/** Muestra de piano más cercana a la nota y la velocidad de reproducción para afinarla. */
export function pianoSample(midi: number): { buffer: AudioBuffer; rate: number } | null {
  if (!bank) return null
  let best = -1
  for (let i = 0; i < PIANO_NOTES.length; i++) {
    if (!bank.has(GROUPS.piano[i])) continue
    if (best < 0 || Math.abs(PIANO_NOTES[i] - midi) < Math.abs(PIANO_NOTES[best] - midi)) best = i
  }
  if (best < 0) return null
  const buffer = bank.get(GROUPS.piano[best])!
  return { buffer, rate: Math.pow(2, (midi - PIANO_NOTES[best]) / 12) }
}
