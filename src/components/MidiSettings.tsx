import { useEffect, useRef, useState } from 'react'
import { connectMidi, DEFAULT_MIDI_MAP, learnMidiBinding, mapMidiMessage, readMidiMap, resetMidiMap, saveMidiMap, type MidiAction, type MidiMap } from '../audio/midiInput'
import type { Section } from '../music/arrange'

interface Props {
  sections: Section[]
  accent: string
  onAction: (action: { type: 'section'; index: number } | { type: 'filter'; value: number }) => void
}

export function MidiSettings({ sections, accent, onAction }: Props) {
  const [map, setMap] = useState<MidiMap>(() => readMidiMap(window.localStorage))
  const [status, setStatus] = useState('Desconectado')
  const [isConnected, setIsConnected] = useState(false)
  const [learnAction, setLearnAction] = useState<MidiAction>({ type: 'section', index: 0 })
  const [learning, setLearning] = useState(false)
  const disconnectRef = useRef<(() => void) | null>(null)
  const mapRef = useRef(map)
  const learningRef = useRef(false)
  const learnActionRef = useRef(learnAction)

  useEffect(() => { mapRef.current = map }, [map])
  useEffect(() => { learnActionRef.current = learnAction }, [learnAction])

  useEffect(() => () => disconnectRef.current?.(), [])

  const start = async () => {
    try {
      disconnectRef.current = await connectMidi((message) => {
        if (learningRef.current) {
          const next = learnMidiBinding(mapRef.current, message, learnActionRef.current)
          if (next !== mapRef.current) {
            mapRef.current = next
            setMap(next)
            saveMidiMap(window.localStorage, next)
            learningRef.current = false
            setLearning(false)
            setStatus('Control aprendido')
          }
          return
        }
        const action = mapMidiMessage(message, mapRef.current)
        if (action) onAction(action)
      }, (count) => {
        setStatus(count ? `${count} dispositivo${count === 1 ? '' : 's'} conectado${count === 1 ? '' : 's'}` : 'Conectado · esperando dispositivo')
      })
      setIsConnected(true)
    } catch (error) {
      setIsConnected(false)
      setStatus((error as Error).message)
    }
  }

  const stop = () => {
    disconnectRef.current?.()
    disconnectRef.current = null
    setIsConnected(false)
    learningRef.current = false
    setLearning(false)
    setStatus('Desconectado')
  }

  const reset = () => {
    const defaults = resetMidiMap(window.localStorage)
    mapRef.current = defaults
    setMap(defaults)
    setLearning(false)
    setStatus('Mapa predeterminado restaurado')
  }

  return (
    <section aria-label="Controlador MIDI" className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="min-w-36 flex-1">
        <p className="text-sm font-semibold text-zinc-200">Controlador MIDI</p>
        <p className="text-xs text-zinc-500" role="status" aria-live="polite">{status}</p>
      </div>
      {isConnected
        ? <button type="button" className="h-10 rounded-lg border border-zinc-700 px-3 text-sm" onClick={stop}>Desconectar</button>
        : <button type="button" className="h-10 rounded-lg border border-zinc-700 px-3 text-sm" onClick={() => void start()}>Conectar MIDI</button>}
      <label className="flex h-10 items-center gap-2 text-xs text-zinc-400">
        Acción
        <select aria-label="Acción a aprender" className="h-10 max-w-48 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100" value={learnAction.type === 'filter' ? 'filter' : `section:${learnAction.index}`} onChange={(event) => { const action = event.target.value === 'filter' ? { type: 'filter' } as const : { type: 'section', index: Number(event.target.value.split(':')[1]) } as const; learnActionRef.current = action; setLearnAction(action) }}>
          {sections.map((section, index) => <option key={index} value={`section:${index}`}>Sección {index + 1}: {section.kind}</option>)}
          <option value="filter">Filtro DJ</option>
        </select>
      </label>
      <button type="button" className="h-10 rounded-lg px-3 text-sm font-semibold text-zinc-950" style={{ background: accent }} onClick={() => { learningRef.current = true; if (!disconnectRef.current) void start(); setLearning(true); setStatus('Toca una nota o mueve un control para asignarlo') }}>
        {learning ? 'Esperando control…' : 'Aprender'}
      </button>
      <button type="button" className="h-10 rounded-lg border border-zinc-700 px-3 text-sm" onClick={reset}>Restablecer</button>
      <span className="sr-only">Mapa predeterminado: notas 36 a 51 seleccionan secciones; CC 1 y 74 controlan el filtro. {Object.keys(DEFAULT_MIDI_MAP).length} asignaciones.</span>
    </section>
  )
}
