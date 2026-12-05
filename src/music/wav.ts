/**
 * Codifica canales PCM float (-1..1) como WAV de 16 bits.
 * Independiente de Tone.js para poder probarlo sin navegador.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  if (channels.length === 0) throw new Error('Se necesita al menos un canal.')
  const numChannels = channels.length
  const length = channels[0].length
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const dataSize = length * blockAlign
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeString = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true) // tamaño del bloque fmt
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i] ?? 0))
      view.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      offset += 2
    }
  }
  return buffer
}

/** Cabecera WAV de 16 bits para `frames` muestras por canal (para escribir el audio por bloques). */
export function wavHeader(frames: number, numChannels: number, sampleRate: number): ArrayBuffer {
  const blockAlign = numChannels * 2
  const dataSize = frames * blockAlign
  if (36 + dataSize > 0xffffffff) throw new Error('El audio es demasiado largo para un WAV.')
  const buffer = new ArrayBuffer(44)
  const view = new DataView(buffer)
  const writeString = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)
  return buffer
}

/** Intercala canales float en PCM de 16 bits (el cuerpo de un bloque WAV). */
export function interleave16(channels: Float32Array[], start = 0, end = channels[0]?.length ?? 0): Int16Array<ArrayBuffer> {
  const n = channels.length
  const frames = Math.max(0, end - start)
  const out = new Int16Array(frames * n)
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < n; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][start + i] ?? 0))
      out[i * n + c] = v < 0 ? v * 0x8000 : v * 0x7fff
    }
  }
  return out
}
