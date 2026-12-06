import { arrangementBars, sectionStarts, variationPatterns, type Arrangement } from './arrange'
import { isAudible } from './generate'
import { chordMidi, degreeToMidi } from './theory'
import { BARS, STEPS, TRACK_IDS, type Song, type Step, type TrackId } from './types'

const PPQ = 480
const TICKS_PER_STEP = PPQ / 4
const OCTAVE = { bass: -12, chords: 12, lead: 24 } as const

interface TimedEvent {
  tick: number
  order: number
  bytes: number[]
}

function u16(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff]
}

function u32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]
}

function ascii(value: string): number[] {
  return Array.from(new TextEncoder().encode(value))
}

function vlq(value: number): number[] {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Invalid MIDI delta time.')
  const bytes = [value & 0x7f]
  value = Math.floor(value / 128)
  while (value > 0) {
    bytes.unshift((value & 0x7f) | 0x80)
    value = Math.floor(value / 128)
  }
  return bytes
}

function chunk(tag: string, data: number[]): number[] {
  return [...ascii(tag), ...u32(data.length), ...data]
}

function meta(type: number, data: number[]): number[] {
  return [0xff, type, ...vlq(data.length), ...data]
}

function encodeTrack(name: string, events: TimedEvent[], endTick: number): number[] {
  const nameBytes = ascii(name)
  const ordered = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order)
  const data = [...vlq(0), ...meta(0x03, nameBytes)]
  let previousTick = 0

  for (const event of ordered) {
    data.push(...vlq(event.tick - previousTick), ...event.bytes)
    previousTick = event.tick
  }
  const finalTick = Math.max(endTick, previousTick)
  data.push(...vlq(finalTick - previousTick), 0xff, 0x2f, 0x00)
  return chunk('MTrk', data)
}

function percussionNote(song: Song, track: TrackId, step: Step): number {
  if (track === 'kick') return 36
  if (track === 'clap') {
    if (song.synth.clapSound === 'snare') return 38
    if (song.synth.clapSound === 'rim') return 37
    return 39
  }
  if (track === 'hats') return step.degree === 1 ? 46 : 42
  switch (song.synth.percSound) {
    case 'rim': return 37
    case 'conga': return 62
    case 'cowbell': return 56
    case 'tambourine': return 54
    case 'tom': return 50
    case 'shaker': return 82
    case 'bongo': return 61
    case 'woodblock': return 76
    case 'triangle': return 81
  }
}

function midiChannel(track: TrackId): number {
  if (track === 'kick' || track === 'clap' || track === 'hats' || track === 'perc') return 9
  if (track === 'bass') return 0
  if (track === 'chords') return 1
  return 2
}

function addNote(
  events: TimedEvent[],
  channel: number,
  pitch: number,
  velocity: number,
  startTick: number,
  duration: number,
  totalTicks: number,
) {
  const note = Math.max(0, Math.min(127, Math.round(pitch)))
  const endTick = Math.min(totalTicks, Math.max(startTick + 1, startTick + Math.round(duration)))
  events.push({ tick: startTick, order: 1, bytes: [0x90 | channel, note, velocity] })
  events.push({ tick: endTick, order: 0, bytes: [0x80 | channel, note, 0] })
}

function addPatternNotes(
  song: Song,
  track: TrackId,
  step: Step,
  chordDegree: number,
  startTick: number,
  totalTicks: number,
  events: TimedEvent[],
) {
  if (!step.on) return
  const channel = midiChannel(track)
  const velocity = step.accent ? 110 : 85

  if (track === 'kick' || track === 'clap' || track === 'hats' || track === 'perc') {
    addNote(events, channel, percussionNote(song, track, step), velocity, startTick, TICKS_PER_STEP / 2, totalTicks)
    return
  }

  if (track === 'chords') {
    const notes = chordMidi(song.root + OCTAVE.chords, song.scale, chordDegree + step.degree, song.chordSize)
    for (const note of notes) {
      addNote(events, channel, note, velocity, startTick, song.synth.chordGate * TICKS_PER_STEP, totalTicks)
    }
    return
  }

  const octave = track === 'bass' ? OCTAVE.bass : OCTAVE.lead
  const note = degreeToMidi(song.root + octave, song.scale, chordDegree + step.degree)
  const duration = step.slide ? TICKS_PER_STEP : TICKS_PER_STEP * 0.75
  addNote(events, channel, note, velocity, startTick, duration, totalTicks)
}

/** Writes a type-1 Standard MIDI File with a tempo track and one named track per song channel. */
export function songToMidi(song: Song, arrangement: Arrangement | null): Uint8Array {
  const totalBars = arrangement ? arrangementBars(arrangement) : BARS
  const totalTicks = totalBars * STEPS * TICKS_PER_STEP
  const byTrack = Object.fromEntries(TRACK_IDS.map((id) => [id, [] as TimedEvent[]])) as Record<TrackId, TimedEvent[]>

  const addBar = (patterns: ReturnType<typeof variationPatterns>, bar: number, chordProgression: number[], layers: Set<TrackId>) => {
    for (let stepIndex = 0; stepIndex < STEPS; stepIndex++) {
      const tick = (bar * STEPS + stepIndex) * TICKS_PER_STEP
      const chordDegree = chordProgression[bar % BARS] ?? song.progression[bar % BARS] ?? 0
      for (const track of TRACK_IDS) {
        if (!layers.has(track) || !isAudible(song, track)) continue
        addPatternNotes(song, track, patterns[track][stepIndex], chordDegree, tick, totalTicks, byTrack[track])
      }
    }
  }

  if (!arrangement) {
    const patterns = variationPatterns(song, 0)
    const allLayers = new Set<TrackId>(TRACK_IDS)
    for (let bar = 0; bar < BARS; bar++) addBar(patterns, bar, song.progression, allLayers)
  } else {
    for (const position of sectionStarts(arrangement)) {
      const section = position.section
      const patterns = variationPatterns(song, section.variation)
      const layers = new Set<TrackId>(section.layers)
      for (let barInSection = 0; barInSection < section.bars; barInSection++) {
        const absoluteBar = position.startBar + barInSection
        addBar(patterns, absoluteBar, section.progression, layers)
      }
    }
  }

  const tempo = Math.round(60_000_000 / song.bpm)
  const conductorEvents: TimedEvent[] = [
    { tick: 0, order: 0, bytes: meta(0x51, [(tempo >>> 16) & 0xff, (tempo >>> 8) & 0xff, tempo & 0xff]) },
    { tick: 0, order: 1, bytes: meta(0x58, [4, 2, 24, 8]) },
  ]
  const tracks = [encodeTrack('Tempo', conductorEvents, totalTicks)]
  for (const id of TRACK_IDS) tracks.push(encodeTrack(id, byTrack[id], totalTicks))

  const header = [...ascii('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)]
  const output = new Uint8Array([...header, ...tracks.flat()])
  return output
}