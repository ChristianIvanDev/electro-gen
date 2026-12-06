import { GENRES } from './genres'
import { parseArrangement, type Arrangement } from './arrange'
import type { GenreId, SoundEra } from './types'

export type ShareMode = 'loop' | 'song'

export interface ShareState {
  genre: GenreId
  seed: number
  era: SoundEra
  mode: ShareMode
  minutes: number
  /** Compressed, base64url-encoded custom arrangement. */
  arr?: string
}

const ownsGenre = (value: string) => Object.prototype.hasOwnProperty.call(GENRES, value)
const isSeed = (value: string | null): value is string => {
  if (value === null || !/^(0|[1-9]\d*)$/.test(value)) return false
  const seed = Number(value)
  return Number.isSafeInteger(seed) && seed <= 0x7fffffff
}

/** Encodes the shareable song settings as a versioned URL hash. */
export function encodeShare(state: ShareState, arrangement?: string): string {
  const params = new URLSearchParams({
    v: '1',
    genre: state.genre,
    seed: String(state.seed),
    era: state.era,
    mode: state.mode,
    minutes: String(state.minutes),
  })
  const base = `#${params.toString()}`
  if (!arrangement) return base
  params.set('arr', arrangement)
  const full = `#${params.toString()}`
  return full.length <= 6000 ? full : base
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Base64url inválido')
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

/** Compacta un mapa editado como JSON deflate-raw y lo devuelve en base64url. */
export async function encodeArrangement(arrangement: Arrangement): Promise<string> {
  const stream = new Blob([JSON.stringify(arrangement)]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()))
}

/** Descomprime y valida un mapa del enlace. Los datos corruptos se ignoran. */
export async function decodeArrangement(encoded: string): Promise<Arrangement | null> {
  try {
    const payload = fromBase64Url(encoded)
    const buffer = new ArrayBuffer(payload.byteLength)
    new Uint8Array(buffer).set(payload)
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return parseArrangement(JSON.parse(await new Response(stream).text()))
  } catch {
    return null
  }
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

    const arr = params.get('arr')
    return { genre: genre as GenreId, seed: Number(seedRaw), era: era as SoundEra, mode, minutes, ...(arr && hash.length <= 6000 ? { arr } : {}) }
  } catch {
    return null
  }
}
