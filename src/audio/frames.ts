import { arrangementBars, type Arrangement } from '../music/arrange'
import type { Song } from '../music/types'

// Sin Tone.js: la app calcula tamaños de exportación sin cargar el motor de audio.

export const RENDER_SR = 44100
/** Cola de reverb añadida al final del WAV de una canción completa. */
export const TAIL_SECONDS = 3

/** Duración en muestras del WAV de una canción completa (incluye la cola de reverb). */
export function songRenderFrames(song: Song, arr: Arrangement, sampleRate = RENDER_SR): number {
  const seconds = (arrangementBars(arr) * 4 * 60) / song.bpm
  return Math.round((seconds + TAIL_SECONDS) * sampleRate)
}
