import { GENRES } from './genres'
import type { GenreId, SoundEra } from './types'

export type ShareMode = 'loop' | 'song'

export interface ShareState {
  genre: GenreId
  seed: number
  era: SoundEra
  mode: ShareMode
  minutes: number
}

const ownsGenre = (value: string) => Object.prototype.hasOwnProperty.call(GENRES, value)
const isSeed = (value: string | null): value is string => {
  if (value === null || !/^(0|[1-9]\d*)$/.test(value)) return false
  const seed = Number(value)
  return Number.isSafeInteger(seed) && seed <= 0x7fffffff
}

/** Encodes the shareable song settings as a versioned URL hash. */
export function encodeShare(state: ShareState): string {
  const params = new URLSearchParams({
    v: '1',
    genre: state.genre,
    seed: String(state.seed),
    era: state.era,
    mode: state.mode,
    minutes: String(state.minutes),
  })
  return `#${params.toString()}`
}

/** Decodes and validates a share hash; malformed or unsupported links return null. */
export function decodeShare(hash: string): ShareState | null {
  try {
    const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
    const version = params.get('v')
    const genre = params.get('genre')
    const seedRaw = params.get('seed')
    const era = params.get('era')
    const mode = params.get('mode')
    const minutesRaw = params.get('minutes')

    if (version !== '1' || !genre || !ownsGenre(genre) || !isSeed(seedRaw)) return null
    if (era !== 'modern' && era !== 'classic') return null
    if (mode !== 'loop' && mode !== 'song') return null
    if (minutesRaw === null || !/^(0|[1-9]\d*)$/.test(minutesRaw)) return null
    const minutes = Number(minutesRaw)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return null

    return { genre: genre as GenreId, seed: Number(seedRaw), era: era as SoundEra, mode, minutes }
  } catch {
    return null
  }
}