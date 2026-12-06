import { describe, expect, it } from 'vitest'
import { crc32, createZip } from '../src/music/zip'

describe('ZIP store writer', () => {
  it('computes the standard CRC32 for a known byte sequence', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('writes local and central directory records that list every filename', async () => {
    const zip = await createZip([
      { name: '01-kick.wav', data: new TextEncoder().encode('kick') },
      { name: '02-bass.wav', data: new TextEncoder().encode('bass') },
    ])
    const bytes = new Uint8Array(await zip.arrayBuffer())
    const view = new DataView(bytes.buffer)
    const names: string[] = []
    for (let i = 0; i < bytes.length - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) {
        const nameLength = view.getUint16(i + 28, true)
        names.push(new TextDecoder().decode(bytes.subarray(i + 46, i + 46 + nameLength)))
      }
    }
    expect(names).toEqual(['01-kick.wav', '02-bass.wav'])
  })

  it('can be reopened by a small reader for stored local entries', async () => {
    const contents = new TextEncoder().encode('real stem bytes')
    const bytes = new Uint8Array(await (await createZip([{ name: 'stem.wav', data: contents }])).arrayBuffer())
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    const nameLength = view.getUint16(26, true)
    const extraLength = view.getUint16(28, true)
    const start = 30 + nameLength + extraLength
    const size = view.getUint32(18, true)
    expect(new TextDecoder().decode(bytes.subarray(start, start + size))).toBe('real stem bytes')
    const centralOffset = bytes.findIndex((_, index) => index < bytes.length - 4 && view.getUint32(index, true) === 0x02014b50)
    expect(view.getUint32(14, true)).toBe(view.getUint32(centralOffset + 16, true))
  })
})


