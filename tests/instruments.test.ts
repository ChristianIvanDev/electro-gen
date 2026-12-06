import { describe, expect, it } from 'vitest'
import { nearestPitched, PITCHED } from '../src/audio/samples'
import { GENRES, GENRE_IDS } from '../src/music/genres'
import { songFromJson, songToJson } from '../src/music/serialize'
import { generateSong } from '../src/music/generate'
import { songToMidi } from '../src/music/midi'

const PITCHED_GROUP_LENGTHS = { piano: 7, vibes: 8, marimba: 6, sax: 7, upright: 7, strings: 10, trombone: 5, trumpet: 11, pianoSoft: 7, vibesSoft: 8, saxSoft: 7, stringsSoft: 10, uprightB: 7, tromboneB: 5, trumpetB: 11 } as const
const VALID = {
  percSound: ['shaker', 'conga', 'cowbell', 'rim', 'tom', 'tambourine', 'bongo', 'woodblock', 'triangle'],
  bassSound: ['fm', 'growl', 'acid303', 'sub', 'reese', 'organ', 'rolling', 'wobble', 'rumble', 'upright'],
  chordSound: ['widepad', 'vocal', 'futurepluck', 'juno', 'rhodes', 'organ', 'piano', 'grand', 'vibes', 'marimba', 'strings', 'brass', 'supersaw', 'dubstab', 'hoover', 'pluck'],
  leadSound: ['pluck', 'acid', 'supersaw', 'bell', 'hoover', 'sine', 'sax', 'marimba'],
}
const GM_NOTES = { bongo: 61, woodblock: 76, triangle: 81 } as const

describe('nearestPitched', () => {
  it('chooses the closest available sample', () => {
    expect(nearestPitched([48, 60, 72], [true, true, true], 68)).toEqual({ index: 2, rate: 2 ** (-4 / 12) })
  })

  it('skips unavailable samples and returns null when none are available', () => {
    expect(nearestPitched([48, 60, 72], [false, true, false], 71)).toEqual({ index: 1, rate: 2 ** (11 / 12) })
    expect(nearestPitched([48, 60], [false, false], 55)).toBeNull()
  })

  it('sets playback rate to two for a sample one octave below the target', () => {
    expect(nearestPitched([60], [true], 72)).toEqual({ index: 0, rate: 2 })
  })
})

describe('PITCHED sample maps', () => {
  it('are ascending and match the number of samples in each pitched group', () => {
    for (const [group, notes] of Object.entries(PITCHED)) {
      expect(notes.length, group).toBe(PITCHED_GROUP_LENGTHS[group as keyof typeof PITCHED_GROUP_LENGTHS])
      expect(notes.every((note, index) => index === 0 || notes[index - 1] < note), group).toBe(true)
    }
  })
})

describe('new instrument values', () => {
  it.each(['vibes', 'marimba'] as const)('round-trips %s as a chord instrument', (chordSound) => {
    const song = generateSong('house', 12)
    song.synth.chordSound = chordSound
    expect(songFromJson(songToJson(song)).synth.chordSound).toBe(chordSound)
  })

  it.each(['sax', 'marimba'] as const)('round-trips %s as a lead instrument', (leadSound) => {
    const song = generateSong('house', 12)
    song.synth.leadSound = leadSound
    expect(songFromJson(songToJson(song)).synth.leadSound).toBe(leadSound)
  })

  it.each(['bongo', 'woodblock', 'triangle'] as const)('round-trips %s as a percussion instrument', (percSound) => {
    const song = generateSong('house', 12)
    song.synth.percSound = percSound
    expect(songFromJson(songToJson(song)).synth.percSound).toBe(percSound)
  })
})

describe('percussion MIDI notes', () => {
  it.each(Object.entries(GM_NOTES) as [keyof typeof GM_NOTES, number][])( '%s emits its General MIDI note on channel 10', (percSound, note) => {
    const song = generateSong('house', 1)
    song.synth.percSound = percSound
    song.tracks.perc.steps[0].on = true
    const bytes = songToMidi(song, null)
    const noteOnChannel10 = Array.from(bytes).some((byte, index) => byte === 0x99 && bytes[index + 1] === note && bytes[index + 2] > 0)
    expect(noteOnChannel10).toBe(true)
  })
})

describe('genre preset instrument values', () => {
  it.each(GENRE_IDS)('%s uses only serializable instruments in both palettes', (genre) => {
    const preset = GENRES[genre]
    for (const [palette, synth] of [['classic', preset.classic], ['modern', preset.synth]] as const) {
      expect(VALID.percSound, `${genre} ${palette} percSound`).toContain(synth.percSound)
      expect(VALID.bassSound, `${genre} ${palette} bassSound`).toContain(synth.bassSound)
      expect(VALID.chordSound, `${genre} ${palette} chordSound`).toContain(synth.chordSound)
      expect(VALID.leadSound, `${genre} ${palette} leadSound`).toContain(synth.leadSound)
    }
  })
})

describe('capas y tomas', () => {
  it('elige capa suave sin acento, la fuerte con acento y alterna la segunda toma', async () => {
    const { pickVariant, PITCHED } = await import('../src/audio/samples')
    expect(pickVariant('piano', 0.72, 0)).toBe('pianoSoft')
    expect(pickVariant('piano', 0.9, 0.9)).toBe('piano')
    expect(pickVariant('upright', 0.72, 0.2)).toBe('upright')
    expect(pickVariant('upright', 0.72, 0.7)).toBe('uprightB')
    expect(pickVariant('marimba', 0.5, 0.9)).toBe('marimba')
    expect(PITCHED.pianoSoft).toEqual(PITCHED.piano)
    expect(PITCHED.trumpetB).toEqual(PITCHED.trumpet)
  })
})
