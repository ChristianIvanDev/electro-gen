import { songFromJson, songToJson } from './serialize'
import { GENRES } from './genres'
import { type Arrangement, parseArrangement } from './arrange'
import type { Song } from './types'

export const LIBRARY_KEY = 'electro-gen:library:v1'
export type LibraryMode = 'loop' | 'song'
export interface LibraryEntry {
  id: string
  name: string
  createdAt: number
  favorite: boolean
  song: string
  mode: LibraryMode
  minutes: number | null
  arrangement?: Arrangement
}
interface LibraryData { version: 1; songs: LibraryEntry[]; history: LibraryEntry[] }
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const fresh = (): LibraryData => ({ version: 1, songs: [], history: [] })
function read(storage: StorageLike): LibraryData {
  try {
    const value = JSON.parse(storage.getItem(LIBRARY_KEY) ?? 'null') as Partial<LibraryData> | null
    if (!value || value.version !== 1) return fresh()
    const clean = (items: unknown): LibraryEntry[] => Array.isArray(items) ? items.flatMap((raw) => {
      try {
        if (!raw || typeof raw !== 'object') return []
        const item = raw as Partial<LibraryEntry>
        if (typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.song !== 'string') return []
        const parsed = songFromJson(item.song)
        return [{ id: item.id, name: item.name, createdAt: Number(item.createdAt) || 0, favorite: Boolean(item.favorite), song: songToJson(parsed), mode: item.mode === 'song' ? 'song' : 'loop', minutes: typeof item.minutes === 'number' ? item.minutes : null, ...(parseArrangement(item.arrangement) ? { arrangement: parseArrangement(item.arrangement)! } : {}) }]
      } catch { return [] }
    }) : []
    return { version: 1, songs: clean(value.songs), history: clean(value.history) }
  } catch { return fresh() }
}
function write(storage: StorageLike, data: LibraryData) { storage.setItem(LIBRARY_KEY, JSON.stringify(data)) }
function sort(entries: LibraryEntry[]) { return [...entries].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt) }

export function saveSong(storage: StorageLike, song: Song, options: { name?: string; mode?: LibraryMode; minutes?: number | null; arrangement?: Arrangement } = {}): LibraryEntry {
  const data = read(storage)
  const entry: LibraryEntry = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, name: options.name?.trim() || `${GENRES[song.genre].name} ${song.bpm} BPM`, createdAt: Date.now(), favorite: false, song: songToJson(song), mode: options.mode ?? 'loop', minutes: options.minutes ?? null, ...(options.arrangement ? { arrangement: options.arrangement } : {}) }
  data.songs.push(entry)
  write(storage, data)
  return entry
}
export function listSongs(storage: StorageLike, kind: 'library' | 'history' = 'library'): LibraryEntry[] {
  const data = read(storage)
  return kind === 'history' ? [...data.history] : sort(data.songs)
}
export function renameSong(storage: StorageLike, id: string, name: string) {
  const data = read(storage); const entry = data.songs.find((item) => item.id === id)
  if (entry && name.trim()) entry.name = name.trim()
  write(storage, data)
}
export function deleteSong(storage: StorageLike, id: string) {
  const data = read(storage); data.songs = data.songs.filter((entry) => entry.id !== id); write(storage, data)
}
export function toggleFavorite(storage: StorageLike, id: string) {
  const data = read(storage); const entry = data.songs.find((item) => item.id === id)
  if (entry) entry.favorite = !entry.favorite
  write(storage, data)
}
export function pushHistory(storage: StorageLike, song: Song, mode: LibraryMode = 'loop', minutes: number | null = null, arrangement?: Arrangement) {
  const data = read(storage)
  data.history = data.history.filter((entry) => {
    try { const old = songFromJson(entry.song); return old.genre !== song.genre || old.seed !== song.seed } catch { return false }
  })
  data.history.unshift({ id: `${song.genre}-${song.seed}`, name: `${GENRES[song.genre].name} · semilla ${song.seed}`, createdAt: Date.now(), favorite: false, song: songToJson(song), mode, minutes, ...(arrangement ? { arrangement } : {}) })
  data.history = data.history.slice(0, 20)
  write(storage, data)
}
