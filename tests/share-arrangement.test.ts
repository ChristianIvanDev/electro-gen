import { describe, expect, it } from 'vitest'
import { decodeArrangement, encodeArrangement, decodeShare, encodeShare } from '../src/music/share'
import { generateArrangement } from '../src/music/arrange'
import { generateSong } from '../src/music/generate'

describe('edited arrangement sharing', () => {
  it('compresses and restores a validated edited arrangement', async () => {
    const source = generateArrangement(generateSong('house', 8), 5)
    source.sections[1].locked = true
    const encoded = await encodeArrangement(source)
    expect(await decodeArrangement(encoded)).toEqual(source)
  })

  it('includes the encoded map in a share hash and keeps legacy hashes readable', async () => {
    const arrangement = generateArrangement(generateSong('techno', 27), 5)
    const state = { genre: 'techno' as const, seed: 27, era: 'modern' as const, mode: 'song' as const, minutes: 5 }
    const hash = encodeShare(state, await encodeArrangement(arrangement))
    expect(decodeShare(hash)?.arr).toBeTruthy()
    expect(decodeShare(encodeShare(state))?.arr).toBeUndefined()
    expect(await decodeArrangement(decodeShare(hash)!.arr!)).toEqual(arrangement)
  })

  it('omits an oversized map and rejects corrupt or invalid compressed data', async () => {
    const state = { genre: 'house' as const, seed: 1, era: 'modern' as const, mode: 'song' as const, minutes: 5 }
    expect(decodeShare(encodeShare(state, 'x'.repeat(7000)))?.arr).toBeUndefined()
    expect(await decodeArrangement('not base64!')).toBeNull()
  })
})
