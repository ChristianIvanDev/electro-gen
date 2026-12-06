import { describe, expect, it } from 'vitest'
import { DEFAULT_MIDI_MAP, mapMidiMessage, parseMidiMessage, learnMidiBinding, readMidiMap, resetMidiMap, saveMidiMap, MIDI_MAP_KEY, type MidiAction } from '../src/audio/midiInput'

class MemoryStorage {
  values = new Map<string, string>()
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

describe('MIDI message parser and bindings', () => {
  it('parses note on/off and treats zero velocity as note off', () => {
    expect(parseMidiMessage([0x90, 36, 100])).toEqual({ type: 'note', note: 36, velocity: 100, on: true })
    expect(parseMidiMessage([0x80, 36, 64])).toEqual({ type: 'note', note: 36, velocity: 64, on: false })
    expect(parseMidiMessage([0x90, 36, 0])).toEqual({ type: 'note', note: 36, velocity: 0, on: false })
  })

  it('maps default notes to sections and CC 1 or 74 to the centered DJ filter', () => {
    expect(mapMidiMessage(parseMidiMessage([0x90, 36, 1])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'section', index: 0 })
    expect(mapMidiMessage(parseMidiMessage([0x90, 40, 90])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'section', index: 4 })
    expect(mapMidiMessage(parseMidiMessage([0x90, 51, 1])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'section', index: 15 })
    expect(mapMidiMessage(parseMidiMessage([0x80, 40, 64])!, DEFAULT_MIDI_MAP)).toBeNull()
    expect(mapMidiMessage(parseMidiMessage([0xb0, 1, 64])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'filter', value: 0 })
    expect(mapMidiMessage(parseMidiMessage([0xb0, 74, 127])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'filter', value: 1 })
    expect(mapMidiMessage(parseMidiMessage([0xb0, 1, 0])!, DEFAULT_MIDI_MAP)).toEqual({ type: 'filter', value: -1 })
  })

  it('learns a note or controller for the selected action', () => {
    const action: MidiAction = { type: 'section', index: 3 }
    const map = learnMidiBinding(DEFAULT_MIDI_MAP, { type: 'note', note: 60, velocity: 90, on: true }, action)
    expect(mapMidiMessage({ type: 'note', note: 60, velocity: 90, on: true }, map)).toEqual(action)
  })

  it('persists custom bindings and restores the default map', () => {
    const storage = new MemoryStorage()
    const learned = learnMidiBinding(DEFAULT_MIDI_MAP, { type: 'cc', controller: 20, value: 1 }, { type: 'section', index: 2 })
    saveMidiMap(storage as unknown as Storage, learned)
    expect(readMidiMap(storage as unknown as Storage)['cc:20']).toEqual({ type: 'section', index: 2 })
    resetMidiMap(storage as unknown as Storage)
    expect(readMidiMap(storage as unknown as Storage)['cc:20']).toBeUndefined()
    expect(storage.values.has(MIDI_MAP_KEY)).toBe(true)
  })
})
