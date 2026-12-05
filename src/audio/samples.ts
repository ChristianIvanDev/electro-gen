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
const counters: Partial<Record<SampleGroup, number>> = {}

/** Carga todas las muestras. Devuelve false si falla (el motor sigue con síntesis). */
export function loadSamples(): Promise<boolean> {
  if (bank) return Promise.resolve(true)
  if (!loading) {
    loading = (async () => {
      try {
        // Un contexto offline mínimo basta para decodificar; los AudioBuffer sirven en cualquier contexto.
        const decoder = new OfflineAudioContext(1, 1, 44100)
        const names = Object.values(GROUPS).flat()
        const base = import.meta.env.BASE_URL
        const entries = await Promise.all(
          names.map(async (name) => {
            const res = await fetch(`${base}samples/${name}.wav`)
            if (!res.ok) throw new Error(`No se pudo cargar ${name}`)
            return [name, await decoder.decodeAudioData(await res.arrayBuffer())] as const
          }),
        )
        bank = new Map(entries)
        return true
      } catch {
        loading = null
        return false
      }
    })()
  }
  return loading
}

export function samplesReady(): boolean {
  return bank !== null
}

/** Siguiente muestra del grupo (round robin: dos golpes seguidos nunca suenan idénticos). */
export function nextSample(group: SampleGroup): AudioBuffer | null {
  if (!bank) return null
  const list = GROUPS[group]
  const i = counters[group] ?? 0
  counters[group] = (i + 1) % list.length
  return bank.get(list[i]) ?? null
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
  let best = 0
  for (let i = 1; i < PIANO_NOTES.length; i++) if (Math.abs(PIANO_NOTES[i] - midi) < Math.abs(PIANO_NOTES[best] - midi)) best = i
  const buffer = bank.get(GROUPS.piano[best])
  if (!buffer) return null
  return { buffer, rate: Math.pow(2, (midi - PIANO_NOTES[best]) / 12) }
}

/** Reinicia el round robin para que cada render offline sea idéntico. */
export function resetRoundRobin() {
  for (const k of Object.keys(counters)) delete counters[k as SampleGroup]
}
