import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioEngine, renderWav, type TransportState } from './audio/engine'
import { Sequencer } from './components/Sequencer'
import { applyPalette, generateSong } from './music/generate'
import { GENRES, GENRE_IDS } from './music/genres'
import { progressionNames, SCALE_LABELS } from './music/names'
import { randomSeed } from './music/random'
import { SongFormatError, songFromJson, songToJson } from './music/serialize'
import { midiToName } from './music/theory'
import { STEPS, type GenreId, type Song, type Step, type TrackId } from './music/types'

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export default function App() {
  const [song, setSong] = useState<Song>(() => generateSong('house', randomSeed()))
  const [selectedGenre, setSelectedGenre] = useState<GenreId>('house')
  const [transport, setTransport] = useState<TransportState>('stopped')
  const [position, setPosition] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [engine] = useState(() => new AudioEngine(song, (i) => setPosition(i)))
  const engineRef = useRef<AudioEngine>(engine)
  const fileRef = useRef<HTMLInputElement>(null)

  // Cada cambio del estado llega al motor al instante (tempo, filtro, mezcla, pasos).
  useEffect(() => {
    engineRef.current?.update(song)
  }, [song])

  useEffect(() => () => engineRef.current?.dispose(), [])

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(null), 4000)
    return () => clearTimeout(t)
  }, [message])

  const accent = GENRES[song.genre].color
  const selectedAccent = GENRES[selectedGenre].color

  const play = useCallback(async () => {
    try {
      await engineRef.current?.play()
      setTransport('playing')
    } catch {
      setMessage('El navegador bloqueó el audio. Pulsa Play otra vez.')
    }
  }, [])
  const pause = () => {
    engineRef.current?.pause()
    setTransport('paused')
  }
  const stop = () => {
    engineRef.current?.stop()
    setTransport('stopped')
    setPosition(null)
  }

  const generate = () => {
    setSong((s) => generateSong(selectedGenre, randomSeed(), s.synth.era))
  }

  // Barra espaciadora: play/pausa.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'BUTTON' || el.tagName === 'SELECT') return
      e.preventDefault()
      if (transport === 'playing') pause()
      else void play()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [transport, play])

  const updateStep = (track: TrackId, index: number, patch: Partial<Step>) => {
    setSong((s) => {
      const steps = s.tracks[track].steps.map((st, i) => (i === index ? { ...st, ...patch } : st))
      return { ...s, tracks: { ...s.tracks, [track]: { ...s.tracks[track], steps } } }
    })
  }
  const toggleTrack = (track: TrackId, key: 'muted' | 'solo') => {
    setSong((s) => ({ ...s, tracks: { ...s.tracks, [track]: { ...s.tracks[track], [key]: !s.tracks[track][key] } } }))
  }
  const setVolume = (track: TrackId, volume: number) => {
    setSong((s) => ({ ...s, tracks: { ...s.tracks, [track]: { ...s.tracks[track], volume } } }))
  }
  const setSynth = (patch: Partial<Song['synth']>) => setSong((s) => ({ ...s, synth: { ...s.synth, ...patch } }))

  const exportWav = async () => {
    setExporting(true)
    try {
      const blob = await renderWav(song)
      download(blob, `electro-gen-${song.genre}-${song.bpm}bpm.wav`)
      setMessage('WAV exportado (2 vueltas del loop).')
    } catch (e) {
      setMessage(`No se pudo exportar: ${(e as Error).message}`)
    } finally {
      setExporting(false)
    }
  }

  const saveJson = () => {
    download(new Blob([songToJson(song)], { type: 'application/json' }), `electro-gen-${song.genre}-${song.seed}.json`)
    setMessage('Patrón guardado en JSON.')
  }

  const loadJson = async (file: File) => {
    try {
      const loaded = songFromJson(await file.text())
      setSong(loaded)
      setSelectedGenre(loaded.genre)
      setMessage(`Cargado: ${GENRES[loaded.genre].name}, ${loaded.bpm} BPM.`)
    } catch (e) {
      setMessage(e instanceof SongFormatError ? e.message : 'No se pudo leer el archivo.')
    }
  }

  const bar = position === null ? null : Math.floor(position / STEPS)
  const step = position === null ? null : position % STEPS
  const chords = progressionNames(song)
  const cutoffPos = Math.log(song.synth.cutoff / 60) / Math.log(18000 / 60)

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-5 px-3 py-5 text-zinc-300 sm:px-6 sm:py-8" style={{ ['--accent' as string]: accent }}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-zinc-50 sm:text-3xl">
            electro<span style={{ color: accent }}>·</span>gen
          </h1>
          <p className="text-sm text-zinc-400">Elige un estilo, genera una pista y edítala mientras suena. Sin teoría musical.</p>
        </div>
        <a
          href="https://github.com/ChristianIvanDev/electro-gen"
          className="text-xs text-zinc-500 underline-offset-4 hover:text-zinc-200 hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          Código en GitHub
        </a>
      </header>

      {/* 1. Género */}
      <section aria-labelledby="genre-title" className="flex flex-col gap-3">
        <h2 id="genre-title" className="text-xs font-semibold uppercase tracking-widest text-zinc-500">
          1 · Estilo
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {GENRE_IDS.map((id) => {
            const g = GENRES[id]
            const selected = id === selectedGenre
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedGenre(id)}
                aria-pressed={selected}
                className={[
                  'flex flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color,transform] duration-150 ease-out active:scale-[0.98]',
                  selected ? 'bg-zinc-900' : 'border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900',
                ].join(' ')}
                style={selected ? { borderColor: g.color, boxShadow: `inset 0 0 0 1px ${g.color}` } : undefined}
              >
                <span className="text-sm font-bold text-zinc-100">{g.name}</span>
                <span className="font-mono text-[11px]" style={{ color: g.color }}>
                  {g.bpm[0]}–{g.bpm[1]} BPM
                </span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-col gap-1 rounded-xl border border-zinc-800/80 bg-zinc-900/30 px-4 py-3 text-sm">
          <p className="text-zinc-200">{GENRES[selectedGenre].tagline}.</p>
          <p className="text-xs text-zinc-500">
            Referencias: <span className="text-zinc-400">{GENRES[selectedGenre].references.join(' · ')}</span>
          </p>
        </div>
      </section>

      {/* 2. Transporte */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
        <button
          type="button"
          onClick={generate}
          className="h-11 rounded-xl px-5 font-bold text-zinc-950 transition-transform duration-100 ease-out active:scale-95"
          style={{ background: selectedAccent }}
        >
          Generar {GENRES[selectedGenre].name}
        </button>
        <div className="mx-1 hidden h-8 w-px bg-zinc-800 sm:block" />
        <TransportButton label="Play" active={transport === 'playing'} onClick={() => void play()} accent={accent}>
          <path d="M7 5v14l11-7z" />
        </TransportButton>
        <TransportButton label="Pausa" active={transport === 'paused'} onClick={pause} accent={accent}>
          <path d="M7 5h4v14H7zM13 5h4v14h-4z" />
        </TransportButton>
        <TransportButton label="Stop" active={false} onClick={stop} accent={accent}>
          <path d="M6 6h12v12H6z" />
        </TransportButton>
        <div className="ml-auto flex items-center gap-4 font-mono text-xs">
          <span className="text-zinc-500">
            compás <span className="text-zinc-100">{bar === null ? '–' : bar + 1}</span>/4
          </span>
          <span className="flex gap-1" aria-hidden>
            {[0, 1, 2, 3].map((b) => (
              <span key={b} className="h-2 w-6 rounded-full transition-colors duration-75" style={{ background: bar === b ? accent : '#27272a' }} />
            ))}
          </span>
        </div>
      </section>

      {/* Información de la pista */}
      <section className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span>
          <span className="text-zinc-500">Pista: </span>
          <span className="font-semibold" style={{ color: accent }}>
            {GENRES[song.genre].name}
          </span>
        </span>
        <span>
          <span className="text-zinc-500">Tonalidad: </span>
          <span className="text-zinc-100">
            {midiToName(song.root).replace(/-?\d+$/, '')} {SCALE_LABELS[song.scale]}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-zinc-500">Acordes:</span>
          {chords.map((c, i) => (
            <span
              key={i}
              className="rounded-md border px-2 py-0.5 font-mono text-xs transition-colors duration-75"
              style={{ borderColor: bar === i ? accent : '#3f3f46', color: bar === i ? accent : '#e4e4e7' }}
            >
              {c}
            </span>
          ))}
        </span>
        <span className="font-mono text-xs text-zinc-600">semilla {song.seed}</span>
      </section>

      {/* 3. Sonido */}
      <section aria-label="Paleta de sonido" className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Paleta</span>
        <div role="radiogroup" aria-label="Paleta de sonido" className="flex rounded-xl border border-zinc-800 bg-zinc-900/60 p-1">
          {(
            [
              ['modern', 'Moderna', 'Capas, estéreo y procesado actual'],
              ['classic', 'Clásica 80/90', 'TR-909/808, TB-303, Juno y M1'],
            ] as const
          ).map(([era, label, hint]) => {
            const active = song.synth.era === era
            return (
              <button
                key={era}
                type="button"
                role="radio"
                aria-checked={active}
                title={hint}
                onClick={() => setSong((s) => applyPalette(s, era))}
                className={[
                  'rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150',
                  active ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100',
                ].join(' ')}
                style={active ? { background: accent } : undefined}
              >
                {label}
              </button>
            )
          })}
        </div>
        <span className="text-xs text-zinc-500">
          {song.synth.era === 'modern' ? 'Bombos por capas, estéreo, bajos FM y pads anchos.' : 'El sonido analógico de las máquinas clásicas.'}
        </span>
      </section>

      <section aria-label="Sonidos" className="grid grid-cols-2 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <Select label="Caja de ritmos" value={song.synth.drumKit} options={KIT_OPTIONS} onChange={(v) => setSynth({ drumKit: v })} />
        <Select label="Clap / caja" value={song.synth.clapSound} options={CLAP_OPTIONS} onChange={(v) => setSynth({ clapSound: v })} />
        <Select label="Percusión" value={song.synth.percSound} options={PERC_OPTIONS} onChange={(v) => setSynth({ percSound: v })} />
        <Select label="Bajo" value={song.synth.bassSound} options={BASS_OPTIONS} onChange={(v) => setSynth({ bassSound: v })} />
        <Select label="Acordes" value={song.synth.chordSound} options={CHORD_OPTIONS} onChange={(v) => setSynth({ chordSound: v })} />
        <Select label="Lead" value={song.synth.leadSound} options={LEAD_OPTIONS} onChange={(v) => setSynth({ leadSound: v })} />
      </section>

      <section aria-label="Controles de sonido" className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:grid-cols-3 lg:grid-cols-6">
        <Fader label="BPM" value={song.bpm} display={`${song.bpm}`} min={60} max={200} step={1} onChange={(v) => setSong((s) => ({ ...s, bpm: v }))} />
        <Fader label="Swing" value={song.swing} display={`${Math.round(song.swing * 100)}%`} min={0} max={0.6} step={0.01} onChange={(v) => setSong((s) => ({ ...s, swing: v }))} />
        <Fader
          label="Cutoff"
          value={cutoffPos}
          display={song.synth.cutoff >= 1000 ? `${(song.synth.cutoff / 1000).toFixed(1)} kHz` : `${Math.round(song.synth.cutoff)} Hz`}
          min={0}
          max={1}
          step={0.001}
          onChange={(v) => setSynth({ cutoff: Math.round(60 * Math.pow(18000 / 60, v)) })}
        />
        <Fader label="Resonance" value={song.synth.resonance} display={song.synth.resonance.toFixed(1)} min={0.5} max={25} step={0.1} onChange={(v) => setSynth({ resonance: v })} />
        <Fader label="Sidechain" value={song.synth.sidechain} display={pct(song.synth.sidechain)} min={0} max={1} step={0.01} onChange={(v) => setSynth({ sidechain: v })} />
        <Fader
          label="Duración acordes"
          value={song.synth.chordGate}
          display={song.synth.chordGate >= 1 ? `${+song.synth.chordGate.toFixed(1)} pasos` : 'stab'}
          min={0.25}
          max={16}
          step={0.25}
          onChange={(v) => setSynth({ chordGate: v })}
        />
        <Fader label="Reverb" value={song.synth.reverb} display={pct(song.synth.reverb)} min={0} max={1} step={0.01} onChange={(v) => setSynth({ reverb: v })} />
        <Fader label="Delay" value={song.synth.delay} display={pct(song.synth.delay)} min={0} max={1} step={0.01} onChange={(v) => setSynth({ delay: v })} />
        <Fader label="Drive bombo" value={song.synth.kickDrive} display={pct(song.synth.kickDrive)} min={0} max={1} step={0.01} onChange={(v) => setSynth({ kickDrive: v })} />
        <Fader label="Tono bombo" value={song.synth.kickTune} display={`${Math.round(song.synth.kickTune)} Hz`} min={35} max={80} step={1} onChange={(v) => setSynth({ kickTune: v })} />
        <Fader label="Caída bombo" value={song.synth.kickDecay} display={`${Math.round(song.synth.kickDecay * 1000)} ms`} min={0.1} max={1.2} step={0.01} onChange={(v) => setSynth({ kickDecay: v })} />
        <Select
          label="Onda 303"
          value={song.synth.bassWave}
          options={WAVE_OPTIONS}
          onChange={(v) => setSynth({ bassWave: v })}
        />
      </section>

      {/* 4. Secuenciador */}
      <section aria-labelledby="seq-title" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="seq-title" className="text-xs font-semibold uppercase tracking-widest text-zinc-500">
            2 · Secuenciador
          </h2>
          <p className="text-xs text-zinc-500">
            Clic enciende un paso · Mayús+clic acento (hats: abierto) · rueda sobre un paso cambia la nota · Espacio: play/pausa
          </p>
        </div>
        <Sequencer song={song} accent={accent} playStep={step} onStepChange={updateStep} onToggle={toggleTrack} onVolume={setVolume} />
      </section>

      {/* 5. Exportar */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
        <span className="mr-2 text-xs font-semibold uppercase tracking-widest text-zinc-500">3 · Exportar</span>
        <ActionButton onClick={() => void exportWav()} disabled={exporting}>
          {exporting ? 'Renderizando…' : 'Descargar .wav'}
        </ActionButton>
        <ActionButton onClick={saveJson}>Guardar JSON</ActionButton>
        <ActionButton onClick={() => fileRef.current?.click()}>Cargar JSON</ActionButton>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void loadJson(f)
            e.target.value = ''
          }}
        />
        <span role="status" aria-live="polite" className="ml-auto text-sm text-zinc-300">
          {message}
        </span>
      </section>

      <footer className="pt-2 text-center text-xs text-zinc-600">
        Todo el sonido se sintetiza en tu navegador con Web Audio y Tone.js. Gratis y de código abierto.
      </footer>
    </div>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`

type Opt<T extends string> = [T, string][]
const KIT_OPTIONS: Opt<Song['synth']['drumKit']> = [
  ['modern', 'Moderno (capas)'],
  ['909', 'TR-909'],
  ['808', 'TR-808'],
  ['707', 'TR-707'],
  ['gabber', 'Gabber (909 saturado)'],
]
const CLAP_OPTIONS: Opt<Song['synth']['clapSound']> = [
  ['clap', 'Clap'],
  ['snare', 'Caja'],
  ['rim', 'Rimshot'],
]
const PERC_OPTIONS: Opt<Song['synth']['percSound']> = [
  ['shaker', 'Shaker'],
  ['conga', 'Congas'],
  ['cowbell', 'Cowbell 808'],
  ['rim', 'Rim / clave'],
  ['tom', 'Toms'],
]
const BASS_OPTIONS: Opt<Song['synth']['bassSound']> = [
  ['fm', 'FM moderno'],
  ['growl', 'Growl (neuro)'],
  ['acid303', 'TB-303 acid'],
  ['sub', 'Sub-bajo'],
  ['organ', 'Órgano M1'],
  ['rolling', 'Rodante (trance/tech)'],
  ['reese', 'Reese (DnB)'],
  ['wobble', 'Wobble (dubstep)'],
  ['rumble', 'Rumble (techno)'],
]
const CHORD_OPTIONS: Opt<Song['synth']['chordSound']> = [
  ['widepad', 'Pad ancho'],
  ['vocal', 'Vocal chops'],
  ['futurepluck', 'Pluck moderno'],
  ['juno', 'Pad Juno'],
  ['rhodes', 'Rhodes'],
  ['piano', 'Piano house M1'],
  ['organ', 'Órgano'],
  ['supersaw', 'Supersaw'],
  ['dubstab', 'Stab dub'],
  ['pluck', 'Pluck'],
  ['hoover', 'Hoover'],
]
const LEAD_OPTIONS: Opt<Song['synth']['leadSound']> = [
  ['pluck', 'Pluck'],
  ['supersaw', 'Supersaw'],
  ['acid', 'Acid 303'],
  ['bell', 'Campana FM'],
  ['hoover', 'Hoover'],
  ['sine', 'Seno suave'],
]
const WAVE_OPTIONS: Opt<Song['synth']['bassWave']> = [
  ['sawtooth', 'Sierra'],
  ['square', 'Cuadrada'],
  ['triangle', 'Triangular'],
  ['sine', 'Senoidal'],
]

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Opt<T>; onChange: (v: T) => void }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-9 rounded-lg border border-zinc-700 bg-zinc-800 px-2 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

function TransportButton({
  label,
  active,
  onClick,
  accent,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  accent: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-700 bg-zinc-800 transition-[background-color,transform] duration-100 ease-out hover:bg-zinc-700 active:scale-95"
      style={active ? { background: accent, borderColor: accent } : undefined}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill={active ? '#09090b' : '#e4e4e7'} aria-hidden>
        {children}
      </svg>
    </button>
  )
}

function Fader({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  display: string
  min: number
  max: number
  step: number
  onChange: (v: number) => void
}) {
  const pct = ((value - min) / (max - min)) * 100
  return (
    <label className="flex flex-col gap-2">
      <span className="flex justify-between text-xs font-semibold uppercase tracking-wider text-zinc-500">
        {label}
        <span className="font-mono normal-case tracking-normal text-zinc-100">{display}</span>
      </span>
      <input
        type="range"
        className="fader"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

function ActionButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-10 rounded-xl border border-zinc-700 bg-zinc-800 px-4 text-sm font-semibold text-zinc-100 transition-[background-color,transform] duration-100 ease-out hover:bg-zinc-700 active:scale-95 disabled:opacity-60"
    >
      {children}
    </button>
  )
}
