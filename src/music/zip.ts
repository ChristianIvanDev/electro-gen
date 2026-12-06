export interface ZipFile {
  name: string
  data: Blob | ArrayBuffer | ArrayBufferView
}

const encoder = new TextEncoder()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function bytes(data: ZipFile['data']): Promise<Uint8Array> | Uint8Array {
  if (data instanceof Blob) return data.arrayBuffer().then((buffer) => new Uint8Array(buffer))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

export async function createZip(files: readonly ZipFile[]): Promise<Blob> {
  const local: BlobPart[] = []
  const central: BlobPart[] = []
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const content = await bytes(file.data)
    if (name.length > 0xffff || content.length > 0xffffffff || offset > 0xffffffff) throw new RangeError('El archivo supera el límite del formato ZIP clásico.')
    const crc = crc32(content)
    const header = new Uint8Array(30 + name.length)
    const view = new DataView(header.buffer)
    view.setUint32(0, 0x04034b50, true)
    view.setUint16(4, 20, true)
    view.setUint16(6, 0x0800, true)
    view.setUint16(8, 0, true)
    view.setUint16(12, 0x21, true)
    view.setUint32(14, crc, true)
    view.setUint32(18, content.length, true)
    view.setUint32(22, content.length, true)
    view.setUint16(26, name.length, true)
    header.set(name, 30)
    const localHeaderBuffer = new ArrayBuffer(header.byteLength)
    new Uint8Array(localHeaderBuffer).set(header)
    const contentBuffer = new ArrayBuffer(content.byteLength)
    new Uint8Array(contentBuffer).set(content)
    local.push(localHeaderBuffer, contentBuffer)

    const record = new Uint8Array(46 + name.length)
    const c = new DataView(record.buffer)
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(4, 20, true)
    c.setUint16(6, 20, true)
    c.setUint16(8, 0x0800, true)
    c.setUint16(10, 0, true)
    c.setUint16(14, 0x21, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, content.length, true)
    c.setUint32(24, content.length, true)
    c.setUint16(28, name.length, true)
    c.setUint32(42, offset, true)
    record.set(name, 46)
    const centralBuffer = new ArrayBuffer(record.byteLength)
    new Uint8Array(centralBuffer).set(record)
    central.push(centralBuffer)
    offset += header.length + content.length
    if (offset > 0xffffffff) throw new RangeError('El archivo supera el límite del formato ZIP clásico.')
  }
  const centralSize = central.reduce((size, part) => size + (part as ArrayBuffer).byteLength, 0)
  const end = new Uint8Array(22)
  const e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true)
  e.setUint16(8, files.length, true)
  e.setUint16(10, files.length, true)
  e.setUint32(12, centralSize, true)
  e.setUint32(16, offset, true)
  return new Blob([...local, ...central, end], { type: 'application/zip' })
}
