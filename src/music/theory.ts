import type { ChordSize, ScaleId } from './types'

/** Intervalos en semitonos desde la tónica. */
export const SCALES: Record<ScaleId, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export function midiToName(midi: number): string {
  const n = Math.round(midi)
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

/**
 * Nota MIDI del grado `degree` de la escala a partir de `root`.
 * Admite grados negativos y mayores que la escala (cambian de octava).
 */
export function degreeToMidi(root: number, scale: ScaleId, degree: number): number {
  const steps = SCALES[scale]
  const len = steps.length
  const d = Math.round(degree)
  const octave = Math.floor(d / len)
  const idx = ((d % len) + len) % len
  return root + octave * 12 + steps[idx]
}

/** Acorde apilado por terceras sobre el grado `degree` (tríada, 7ª o 9ª). */
export function chordMidi(root: number, scale: ScaleId, degree: number, size: ChordSize): number[] {
  const notes: number[] = []
  for (let i = 0; i < size; i++) notes.push(degreeToMidi(root, scale, degree + i * 2))
  return notes
}

/** Intervalos en semitonos de un acorde respecto a su fundamental (útil para pruebas). */
export function chordIntervals(notes: number[]): number[] {
  return notes.map((n) => n - notes[0])
}
