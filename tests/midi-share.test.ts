import { describe, expect, it } from 'vitest'
import { generateArrangement } from '../src/music/arrange'
import { generateSong } from '../src/music/generate'
import { decodeShare, encodeShare, type ShareState } from '../src/music/share'
import { songToMidi } from '../src/music/midi'
import { TRACK_IDS, type Song, type TrackId } from '../src/music/types'

interface MidiTrack {
  name: string | null
  events: MidiEvent[]
}
type MidiEvent =
  | { tick: number; kind: 'meta'; metaType: number; data: number[] }
  | { tick: number; kind: 'noteOn' | 'noteOff'; channel: number; note: number; velocity: number }

function readU32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, false)
}

function readVlq(bytes: Uint8Array, cursor: { value: number }): number {
  let result = 0
  let byte: number
  do {
    byte = bytes[cursor.value++]
    result = (result << 7) | (byte & 0x7f)
  } while (byte & 0x80)
  return result
}

function parseTracks(bytes: Uint8Array): MidiTrack[] {
  const tracks: MidiTrack[] = []
  let offset = 14
  while (offset < bytes.length) {
    expect(String.fromCharCode(...bytes.slice(offset, offset + 4))).toBe('MTrk')
    const length = readU32(bytes, offset + 4)
    const data = bytes.slice(offset + 8, offset + 8 + length)
    const cursor = { value: 0 }
    let tick = 0
    let name: string | null = null
    const events: MidiEvent[] = []
    while (cursor.value < data.length) {
      tick += readVlq(data, cursor)
      const status = data[cursor.value++]
      if (status === 0xff) {
        const metaType = data[cursor.value++]
        const size = readVlq(data, cursor)
        const payload = Array.from(data.slice(cursor.value, cursor.value + size))
        cursor.value += size
        events.push({ tick, kind: 'meta', metaType, data: payload })
        if (metaType === 0x03) name = new TextDecoder().decode(new Uint8Array(payload))
        if (metaType === 0x2f) break
      } else {
        const command = status & 0xf0
        const channel = status & 0x0f
        const note = data[cursor.value++]
        const velocity = data[cursor.value++]
        if (command === 0x90 && velocity > 0) events.push({ tick, kind: 'noteOn', channel, note, velocity })
        else if (command === 0x80 || (command === 0x90 && velocity === 0)) {
          events.push({ tick, kind: 'noteOff', channel, note, velocity })
        }
      }
    }
    tracks.push({ name, events })
    offset += 8 + length
  }
  return tracks
}

function midiFixture(): Song {
  const song = generateSong('house', 1)
  song.root = 60
  song.scale = 'minor'
  song.bpm = 120
  song.progression = [0, 0, 0, 0]
  song.chordSize = 3
  song.synth.clapSound = 'snare'
  song.synth.percSound = 'cowbell'
  song.synth.chordGate = 2
  for (const id of TRACK_IDS) {
    song.tracks[id].steps = song.tracks[id].steps.map(() => ({ on: false, accent: false, slide: false, degree: 0 }))
  }
  const activate = (id: TrackId, index: number, degree = 0, accent = false, slide = false) => {
    song.tracks[id].steps[index] = { on: true, accent, slide, degree }
  }
  activate('kick', 0)
  activate('clap', 1)
  activate('hats', 2, 1)
  activate('perc', 3)
  activate('bass', 4, 0, true)
  activate('chords', 5)
  activate('lead', 6)
  return song
}

function header(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    tag: String.fromCharCode(...bytes.slice(0, 4)),
    headerLength: view.getUint32(4, false),
    format: view.getUint16(8, false),
    trackCount: view.getUint16(10, false),
    division: view.getUint16(12, false),
  }
}

describe('songToMidi', () => {
  it('writes a format-1 SMF header and named tempo/instrument tracks', () => {
    const tracks = parseTracks(songToMidi(midiFixture(), null))
    const bytes = songToMidi(midiFixture(), null)
    const parsedHeader = header(bytes)

    expect(parsedHeader).toEqual({ tag: 'MThd', headerLength: 6, format: 1, trackCount: 8, division: 480 })
    expect(tracks.map((track) => track.name)).toEqual([
      'Tempo', ...TRACK_IDS,
    ])
    const tempo = tracks[0].events.find((event) => event.kind === 'meta' && event.metaType === 0x51)
    expect(tempo).toMatchObject({ tick: 0, data: [0x07, 0xa1, 0x20] })
  })

  it('exports expected drum and pitched notes at their sixteenth-note positions', () => {
    const tracks = parseTracks(songToMidi(midiFixture(), null))
    const notesByTrack = Object.fromEntries(
      tracks.slice(1).map((track) => [
        track.name,
        track.events.filter((event) => event.kind === 'noteOn' && event.tick < 16 * 120).map((event) => event.note),
      ]),
    )

    expect(notesByTrack).toEqual({
      kick: [36],
      clap: [38],
      hats: [46],
      perc: [56],
      bass: [48],
      chords: [72, 75, 79],
      lead: [84],
    })
    const bassAccent = tracks.find((track) => track.name === 'bass')?.events.find((event) => event.kind === 'noteOn')
    expect(bassAccent).toMatchObject({ tick: 4 * 120, velocity: 110, channel: 0 })
    const kick = tracks.find((track) => track.name === 'kick')?.events.find((event) => event.kind === 'noteOn')
    expect(kick).toMatchObject({ tick: 0, velocity: 85, channel: 9 })
    const regularBassNoteOff = tracks.find((track) => track.name === 'bass')?.events.find((event) => event.kind === 'noteOff' && event.note === 48)
    expect(regularBassNoteOff?.tick).toBe(4 * 120 + 90)
    const chordNoteOff = tracks.find((track) => track.name === 'chords')?.events.find((event) => event.kind === 'noteOff' && event.note === 72)
    expect(chordNoteOff?.tick).toBe(5 * 120 + 2 * 120)
  })

  it('extends a bass note through a slide into the next step', () => {
    const song = midiFixture()
    song.tracks.bass.steps[0] = { on: true, accent: false, slide: true, degree: 0 }
    song.tracks.bass.steps[1] = { on: true, accent: false, slide: false, degree: 2 }
    const bass = parseTracks(songToMidi(song, null)).find((track) => track.name === 'bass')!
    const firstNoteOff = bass.events.find((event) => event.kind === 'noteOff' && event.note === 48)

    expect(firstNoteOff?.tick).toBe(120)
    expect(bass.events.find((event) => event.kind === 'noteOn' && event.note === 51)?.tick).toBe(120)
  })

  it('respects mute and solo flags when deciding which notes to export', () => {
    const song = midiFixture()
    song.tracks.kick.muted = true
    song.tracks.bass.solo = true
    const tracks = parseTracks(songToMidi(song, null))

    expect(tracks.find((track) => track.name === 'kick')?.events.some((event) => event.kind === 'noteOn')).toBe(false)
    expect(tracks.find((track) => track.name === 'bass')?.events.some((event) => event.kind === 'noteOn')).toBe(true)
    expect(tracks.find((track) => track.name === 'chords')?.events.some((event) => event.kind === 'noteOn')).toBe(false)
  })

  it('uses arrangement layers and progression for each section bar', () => {
    const song = midiFixture()
    const arrangement = {
      minutes: 1,
      sections: [{
        kind: 'drop' as const,
        bars: 4,
        layers: ['bass', 'chords'] as TrackId[],
        variation: 0,
        progression: [0, 2, 0, 2],
        fill: false,
        sweep: 'none' as const,
      }],
    }
    const tracks = parseTracks(songToMidi(song, arrangement))
    const bass = tracks.find((track) => track.name === 'bass')!
    const bassNotes = bass.events.filter((event) => event.kind === 'noteOn')

    expect(tracks.filter((track) => track.name && !['Tempo', 'bass', 'chords'].includes(track.name))
      .every((track) => !track.events.some((event) => event.kind === 'noteOn'))).toBe(true)
    expect(bassNotes.slice(0, 2)).toMatchObject([
      { tick: 4 * 120, note: 48 },
      { tick: 16 * 120 + 4 * 120, note: 51 },
    ])
  })

  it('extends the MIDI timeline when exporting a full arrangement', () => {
    const song = midiFixture()
    const arrangement = generateArrangement(song, 1)
    const loopEnd = parseTracks(songToMidi(song, null))[0].events.find(
      (event) => event.kind === 'meta' && event.metaType === 0x2f,
    )?.tick
    const songEnd = parseTracks(songToMidi(song, arrangement))[0].events.find(
      (event) => event.kind === 'meta' && event.metaType === 0x2f,
    )?.tick

    expect(songEnd).toBeGreaterThan(loopEnd ?? 0)
  })
})

describe('share links', () => {
  const state: ShareState = {
    genre: 'drum-and-bass',
    seed: 123456,
    era: 'classic',
    mode: 'song',
    minutes: 42,
  }

  it('round-trips genre, seed, palette, mode, and duration through a location hash', () => {
    const hash = encodeShare(state)

    expect(hash.startsWith('#')).toBe(true)
    expect(decodeShare(hash)).toEqual(state)
  })

  it.each([
    '',
    '#',
    '#v=1&genre=toString&seed=1&era=modern&mode=loop&minutes=5',
    '#v=1&genre=constructor&seed=1&era=modern&mode=loop&minutes=5',
    '#v=1&genre=house&seed=-1&era=modern&mode=loop&minutes=5',
    '#v=1&genre=house&seed=1&era=invalid&mode=loop&minutes=5',
    '#v=1&genre=house&seed=1&era=modern&mode=invalid&minutes=5',
    '#v=1&genre=house&seed=1&era=modern&mode=song&minutes=0',
    '#v=1&genre=house&seed=1&era=modern&mode=song&minutes=61',
  ])('returns null for an invalid share hash: %s', (hash) => {
    expect(decodeShare(hash)).toBeNull()
  })
})
