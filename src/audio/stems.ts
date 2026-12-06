import { renderSongWav, renderWav, songRenderFrames } from './engine'
import { createZip, type ZipFile } from '../music/zip'
import { isAudible } from '../music/generate'
import { TRACK_IDS, type Song, type TrackId } from '../music/types'
import type { Arrangement } from '../music/arrange'

interface WritableFile {
  write: (data: Blob | ArrayBuffer | ArrayBufferView) => Promise<void>
  close: () => Promise<void>
  abort: () => Promise<void>
}
interface DirectoryHandle {
  getFileHandle: (name: string, options: { create: boolean }) => Promise<{ createWritable: () => Promise<WritableFile> }>
}
export interface StemExportOptions {
  directory?: DirectoryHandle
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
  onDownload?: (blob: Blob, filename: string) => void
  confirmLarge?: (estimatedBytes: number) => boolean
}

const LABELS: Record<TrackId, string> = { kick: 'kick', clap: 'clap', hats: 'hats', perc: 'perc', bass: 'bass', chords: 'chords', lead: 'lead' }
const LIMIT_BYTES = 3_500_000_000
const WARN_BYTES = 300_000_000

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Renderiza un WAV por pista audible, preservando el arreglo y la mezcla de la canción fuente. */
export async function exportStems(song: Song, arrangement: Arrangement | null, opts: StemExportOptions = {}): Promise<void> {
  const tracks = TRACK_IDS.filter((id) => isAudible(song, id))
  if (!tracks.length) throw new Error('No hay canales audibles para exportar.')
  const frames = arrangement ? songRenderFrames(song, arrangement) : Math.round(((4 * 2 * 4 * 60) / song.bpm + 2.5) * 44100)
  const estimate = frames * 4 * tracks.length

  let directory = opts.directory
  if (!directory && typeof window !== 'undefined') {
    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<DirectoryHandle> }).showDirectoryPicker
    if (picker) {
      try { directory = await picker.call(window) }
      catch (error) { if ((error as Error).name === 'AbortError') throw error }
    }
  }
  if (!directory && estimate > LIMIT_BYTES) throw new RangeError('Los stems superarían 3.5 GB; elige una carpeta para escribirlos por separado.')
  if (!directory && estimate > WARN_BYTES) {
    const accepted = opts.confirmLarge?.(estimate) ?? (typeof window !== 'undefined' && window.confirm(`Los stems ocuparán aproximadamente ${Math.round(estimate / 1e6)} MB en memoria antes de descargarse. ¿Continuar?`))
    if (!accepted) return
  }

  const files: ZipFile[] = []
  for (const [index, track] of tracks.entries()) {
    if (opts.signal?.aborted) throw new DOMException('Exportación cancelada', 'AbortError')
    const filename = `${String(index + 1).padStart(2, '0')}-${LABELS[track]}.wav`
    const soloSong: Song = {
      ...song,
      tracks: Object.fromEntries(TRACK_IDS.map((id) => [id, { ...song.tracks[id], muted: id !== track, solo: false }])) as Song['tracks'],
    }
    if (directory) {
      const file = await directory.getFileHandle(filename, { create: true })
      const writer = await file.createWritable()
      try {
        if (arrangement) {
          await renderSongWav(soloSong, arrangement, {
            signal: opts.signal,
            write: (chunk) => writer.write(chunk),
            onProgress: (fraction) => opts.onProgress?.((index + fraction) / tracks.length),
          })
        } else {
          await writer.write(await renderWav(soloSong))
          opts.onProgress?.((index + 1) / tracks.length)
        }
        await writer.close()
      } catch (error) {
        await writer.abort().catch(() => {})
        throw error
      }
    } else {
      const chunks: BlobPart[] = []
      if (arrangement) {
        await renderSongWav(soloSong, arrangement, {
          signal: opts.signal,
          write: (chunk) => { chunks.push(chunk) },
          onProgress: (fraction) => opts.onProgress?.((index + fraction) / tracks.length),
        })
      } else {
        chunks.push(await renderWav(soloSong))
        opts.onProgress?.((index + 1) / tracks.length)
      }
      files.push({ name: filename, data: new Blob(chunks, { type: 'audio/wav' }) })
    }
  }
  if (!directory) {
    if (estimate > LIMIT_BYTES) throw new RangeError('El ZIP de stems supera el límite de 3.5 GB.')
    const archive = await createZip(files)
    ;(opts.onDownload ?? download)(archive, `electro-gen-${song.genre}-${song.seed}-stems.zip`)
  }
}
