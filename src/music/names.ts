import { chordIntervals, chordMidi, midiToName } from './theory'
import type { Song } from './types'

/** Nombre legible de un acorde a partir de sus notas MIDI (Am7, Cmaj9, G7, Bdim...). */
export function chordName(notes: number[]): string {
  const root = midiToName(notes[0]).replace(/-?\d+$/, '')
  const iv = chordIntervals(notes)
  const third = iv[1]
  const fifth = iv[2]
  const seventh = iv[3]
  const hasNinth = iv.length >= 5
  let quality = ''
  if (third === 3 && fifth === 6) quality = seventh === 9 ? 'dim7' : seventh === 10 ? 'm7b5' : 'dim'
  else if (third === 3) quality = seventh === undefined ? 'm' : seventh === 11 ? 'mMaj7' : 'm7'
  else if (third === 4 && fifth === 8) quality = 'aug'
  else quality = seventh === undefined ? '' : seventh === 11 ? 'maj7' : '7'
  if (hasNinth && quality.endsWith('7')) quality = quality.slice(0, -1) + '9'
  else if (hasNinth && quality.endsWith('7b5')) quality = quality.replace('7b5', '9b5')
  return root + quality
}

export function progressionNames(song: Song): string[] {
  return song.progression.map((deg) => chordName(chordMidi(song.root, song.scale, deg, song.chordSize)))
}

export const SCALE_LABELS: Record<Song['scale'], string> = {
  major: 'mayor',
  minor: 'menor',
  dorian: 'dórica',
  phrygian: 'frigia',
  mixolydian: 'mixolidia',
  harmonicMinor: 'menor armónica',
}
