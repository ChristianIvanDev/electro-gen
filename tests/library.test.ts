import { describe, expect, it } from 'vitest'
import { pushHistory, saveSong, listSongs, renameSong, deleteSong, toggleFavorite, LIBRARY_KEY } from '../src/music/library'
import { generateSong } from '../src/music/generate'

class MemoryStorage {
  private values = new Map<string, string>()
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
  removeItem(key: string) { this.values.delete(key) }
}

describe('song library', () => {
  it('saves a song and supports rename, favorite, and delete', () => {
    const storage = new MemoryStorage()
    const entry = saveSong(storage as unknown as Storage, generateSong('house', 44), { name: 'Night drive', mode: 'song', minutes: 5 })
    expect(listSongs(storage as unknown as Storage).map((item) => item.id)).toContain(entry.id)
    renameSong(storage as unknown as Storage, entry.id, 'Night drive v2')
    toggleFavorite(storage as unknown as Storage, entry.id)
    expect(listSongs(storage as unknown as Storage)[0]).toMatchObject({ name: 'Night drive v2', favorite: true })
    deleteSong(storage as unknown as Storage, entry.id)
    expect(listSongs(storage as unknown as Storage)).toEqual([])
  })

  it('lists favorites before newer non-favorites', () => {
    const storage = new MemoryStorage() as unknown as Storage
    const older = saveSong(storage, generateSong('house', 1), { name: 'older' })
    saveSong(storage, generateSong('techno', 2), { name: 'newer' })
    toggleFavorite(storage, older.id)
    expect(listSongs(storage).map((item) => item.name)).toEqual(['older', 'newer'])
  })

  it('keeps at most twenty history entries without duplicate genre and seed', () => {
    const storage = new MemoryStorage() as unknown as Storage
    pushHistory(storage, generateSong('house', 7))
    pushHistory(storage, generateSong('house', 7))
    expect(listSongs(storage, 'history')).toHaveLength(1)
    for (let seed = 0; seed < 25; seed++) pushHistory(storage, generateSong('techno', seed))
    const history = listSongs(storage, 'history')
    expect(history).toHaveLength(20)
    expect(new Set(history.map((entry) => entry.id)).size).toBe(20)
  })

  it('ignores corrupt or incompatible stored records without throwing', () => {
    const storage = new MemoryStorage() as unknown as Storage
    storage.setItem(LIBRARY_KEY, '{broken json')
    expect(() => listSongs(storage)).not.toThrow()
    storage.setItem(LIBRARY_KEY, JSON.stringify({ version: 999, songs: [{ name: 'bad' }] }))
    expect(() => listSongs(storage)).not.toThrow()
  })
})

