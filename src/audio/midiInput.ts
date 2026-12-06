export type MidiMessage =
  | { type: 'note'; note: number; velocity: number; on: boolean }
  | { type: 'cc'; controller: number; value: number }
export type MidiAction = { type: 'section'; index: number } | { type: 'filter' }
export type MidiMap = Record<string, MidiAction>
export type MidiMappedAction = { type: 'section'; index: number } | { type: 'filter'; value: number }
export const MIDI_MAP_KEY = 'electro-gen:midi-map:v1'

export const DEFAULT_MIDI_MAP: MidiMap = Object.fromEntries([
  ...Array.from({ length: 16 }, (_, index) => [`note:${36 + index}`, { type: 'section', index } as MidiAction]),
  ['cc:1', { type: 'filter' } as MidiAction],
  ['cc:74', { type: 'filter' } as MidiAction],
])

/** Decodes channel voice messages only; note-on with velocity zero is note-off. */
export function parseMidiMessage(data: ArrayLike<number>): MidiMessage | null {
  if (data.length < 3) return null
  const status = data[0] & 0xf0
  const first = data[1]
  const value = data[2]
  if (first > 127 || value > 127) return null
  if (status === 0x90 || status === 0x80) return { type: 'note', note: first, velocity: value, on: status === 0x90 && value > 0 }
  if (status === 0xb0) return { type: 'cc', controller: first, value }
  return null
}

function key(message: MidiMessage): string {
  return message.type === 'note' ? `note:${message.note}` : `cc:${message.controller}`
}

export function mapMidiMessage(message: MidiMessage, map: MidiMap): MidiMappedAction | null {
  const action = map[key(message)]
  if (!action) return null
  if (action.type === 'filter') {
    const raw = message.type === 'cc' ? message.value : message.velocity
    const value = message.type === 'cc' ? Math.max(-1, Math.min(1, (raw - 64) / 63)) : Math.max(-1, Math.min(1, (raw / 127) * 2 - 1))
    return { type: 'filter', value }
  }
  if (message.type === 'note' && !message.on) return null
  if (message.type === 'cc' && message.value === 0) return null
  return { type: 'section', index: action.index }
}

export function learnMidiBinding(map: MidiMap, message: MidiMessage, action: MidiAction): MidiMap {
  if (message.type === 'note' && !message.on) return map
  return { ...map, [key(message)]: action }
}

export function readMidiMap(storage: Pick<Storage, 'getItem'>): MidiMap {
  try {
    const raw = JSON.parse(storage.getItem(MIDI_MAP_KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_MIDI_MAP }
    const result: MidiMap = {}
    for (const [binding, action] of Object.entries(raw)) {
      if (!/^(note|cc):(\d{1,3})$/.test(binding) || !action || typeof action !== 'object') continue
      const item = action as Record<string, unknown>
      if (item.type === 'filter') result[binding] = { type: 'filter' }
      else if (item.type === 'section' && Number.isInteger(item.index) && (item.index as number) >= 0 && (item.index as number) < 400) result[binding] = { type: 'section', index: item.index as number }
    }
    return result
  } catch { return { ...DEFAULT_MIDI_MAP } }
}

export function saveMidiMap(storage: Pick<Storage, 'setItem'>, map: MidiMap): void {
  storage.setItem(MIDI_MAP_KEY, JSON.stringify(map))
}

export function resetMidiMap(storage: Pick<Storage, 'setItem'>): MidiMap {
  const map = { ...DEFAULT_MIDI_MAP }
  saveMidiMap(storage, map)
  return map
}

/** Opens MIDI access and forwards messages while reporting device connection changes. */
export async function connectMidi(
  onMessage: (message: MidiMessage) => void,
  onStatus: (connectedInputs: number) => void = () => {},
): Promise<() => void> {
  if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') {
    throw new Error('Este navegador no admite entrada MIDI.')
  }
  const access = await navigator.requestMIDIAccess()
  const bindInputs = () => {
    let count = 0
    access.inputs.forEach((input) => {
      if (input.state === 'connected') count++
      input.onmidimessage = (event) => {
        const message = event.data ? parseMidiMessage(event.data) : null
        if (message) onMessage(message)
      }
    })
    onStatus(count)
  }
  bindInputs()
  access.addEventListener('statechange', bindInputs)
  return () => {
    access.removeEventListener('statechange', bindInputs)
    access.inputs.forEach((input) => { input.onmidimessage = null })
    onStatus(0)
  }
}
