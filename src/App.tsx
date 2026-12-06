import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TransportState } from './audio/engine'
import { songRenderFrames } from './audio/frames'
import { LazyEngine, loadAudio } from './audio/lazyEngine'
import { Sequencer } from './components/Sequencer'
import { formatTime } from './components/format'
import { Timeline } from './components/Timeline'
import { LivePanel } from './components/LivePanel'
import { MidiSettings } from './components/MidiSettings'
import { Library } from './components/Library'
import { loadSamples } from './audio/samples'
import { arrangementSeconds, generateArrangement, MAX_MINUTES, MIN_MINUTES, parseArrangement, regenerateUnlocked, sectionAt, sectionStarts, type Arrangement } from './music/arrange'
import { applyPalette, generateSong } from './music/generate'
import { songToMidi } from './music/midi'
import { GENRES, GENRE_IDS } from './music/genres'
import { progressionNames, SCALE_LABELS } from './music/names'
import { randomSeed } from './music/random'
import { SongFormatError, songFromJson, songToJson } from './music/serialize'
import { deleteSong as deleteLibrarySong, listSongs, pushHistory, renameSong as renameLibrarySong, saveSong as saveLibrarySong, toggleFavorite as toggleLibraryFavorite, type LibraryEntry } from './music/library'
import { decodeArrangement, decodeShare, encodeArrangement, encodeShare } from './music/share'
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

type Mode = 'loop' | 'song'

/** Duración aleatoria "de disco": casi siempre entre 3 y 9 minutos, a veces una sesión larga. */
function randomMinutes(): number {
  const r = Math.random()
  if (r < 0.75) return 3 + Math.floor(Math.random() * 7)
  if (r < 0.93) return 10 + Math.floor(Math.random() * 11)
  return 30 + Math.floor(Math.random() * 31)
}

interface SaveFileHandle {
  createWritable: () => Promise<{ write: (data: BufferSource | Blob) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }>
}
type SavePicker = (opts: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SaveFileHandle>

export default function App() {
  const [initialShare] = useState(() => decodeShare(window.location.hash))
  const [song, setSong] = useState<Song>(() => initialShare
    ? generateSong(initialShare.genre, initialShare.seed, initialShare.era)
    : generateSong('house', randomSeed()),
  )
  const [selectedGenre, setSelectedGenre] = useState<GenreId>(() => initialShare?.genre ?? 'house')
  const [transport, setTransport] = useState<TransportState>('stopped')
  const [position, setPosition] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(() => initialShare?.mode ?? 'loop')
  const [minutes, setMinutes] = useState(() => initialShare?.minutes ?? 5)
  const [randomLength, setRandomLength] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [customArrangement, setCustomArrangement] = useState<Arrangement | null>(null)
  const [selectedSection, setSelectedSection] = useState<number | null>(null)
  const [queuedSection, setQueuedSection] = useState<number | null>(null)
  const [quantize, setQuantize] = useState<'bar' | 'phrase'>('bar')
  const [performFilter, setPerformFilter] = useState(0)
  const [recording, setRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>(() => listSongs(window.localStorage))
  const [historyEntries, setHistoryEntries] = useState<LibraryEntry[]>(() => listSongs(window.localStorage, 'history'))
  const [engine] = useState(() => new LazyEngine(song, (i) => setPosition(i)))
  const engineRef = useRef<LazyEngine>(engine)
  const fileRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // El arreglo se deriva de la semilla, el tempo y la duración: misma entrada, misma canción.
  const { genre, seed, bpm, progression } = song
  const autoArrangement = useMemo(
    () => (mode === 'song' ? generateArrangement({ ...song, genre, seed, bpm, progression }, minutes) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, minutes, genre, seed, bpm, progression],
  )
  const arrangement = mode === 'song' ? (customArrangement ?? autoArrangement) : null

  const prevBarsRef = useRef<number | null>(null)
  useEffect(() => {
    const nextBars = arrangement ? arrangement.sections.reduce((n, s) => n + s.bars, 0) : null
    if (prevBarsRef.current !== null && nextBars !== null && prevBarsRef.current !== nextBars) {
      engine.rescale(prevBarsRef.current, nextBars)
    }
    prevBarsRef.current = nextBars
    engine.setArrangement(arrangement)
  }, [engine, arrangement])

  useEffect(() => {
    if (!initialShare?.arr) return
    let cancelled = false
    void decodeArrangement(initialShare.arr).then((decoded) => {
      if (cancelled || !decoded) return
      setCustomArrangement(decoded)
      setMode('song')
      setMinutes(decoded.minutes)
    })
    return () => { cancelled = true }
  }, [initialShare])

  useEffect(() => {
    engine.setOnEnd(() => {
      setTransport('stopped')
      setPosition(null)
    })
    engine.setOnQueueChange(setQueuedSection)
  }, [engine])

  useEffect(() => {
    if (!recording) return
    const t = setInterval(() => setRecordingSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [recording])

  // Cada cambio del estado llega al motor al instante (tempo, filtro, mezcla, pasos).
  useEffect(() => {
    engineRef.current?.update(song)
  }, [song])

  useEffect(() => () => engineRef.current?.dispose(), [])

  // Las grabaciones se descargan al abrir la página para que el primer Play sea instantáneo.
  useEffect(() => {
    void loadSamples()
    // El motor (Tone.js) se descarga aparte para que la página aparezca antes; se precarga en
    // reposo para que el primer Play sea inmediato y quede en caché para usar sin conexión.
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1500))
    idle(() => void loadAudio())
  }, [])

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
    const nextMinutes = mode === 'song' && randomLength ? randomMinutes() : minutes
    const nextSong = generateSong(selectedGenre, randomSeed(), song.synth.era)
    setSong(nextSong)
    pushHistory(window.localStorage, nextSong, mode, mode === 'song' ? nextMinutes : null)
    setHistoryEntries(listSongs(window.localStorage, 'history'))
    if (mode === 'song' && randomLength) setMinutes(nextMinutes)
    // Una canción nueva empieza desde el principio, respetando secciones fijadas con candado.
    if (mode === 'song') {
      if (customArrangement?.sections.some((sec) => sec.locked)) {
        setCustomArrangement(regenerateUnlocked(nextSong, nextMinutes, customArrangement))
      } else {
        setCustomArrangement(null)
        setSelectedSection(null)
      }
      engineRef.current?.seek(0)
      setPosition(null)
    }
  }

  const changeMode = (m: Mode) => {
    if (m === mode) return
    engineRef.current?.seek(0)
    setPosition(null)
    setSelectedSection(null)
    setMode(m)
  }

  const seek = (bar: number) => {
    engineRef.current?.seek(bar)
    setPosition(bar * STEPS)
  }

  const handlePerformFilter = (x: number) => {
    setPerformFilter(x)
    engineRef.current?.setPerformFilter(x)
  }

  const toggleRecording = async () => {
    if (!recording) {
      try {
        await engineRef.current?.startRecording()
        setRecordingSeconds(0)
        setRecording(true)
      } catch (e) {
        setMessage((e as Error).message)
      }
      return
    }
    try {
      const blob = await engineRef.current?.stopRecording()
      setRecording(false)
      setRecordingSeconds(0)
      if (blob) {
        const ext = blob.type.includes('ogg') ? 'ogg' : 'webm'
        download(blob, `electro-gen-${song.genre}-${song.bpm}bpm-live.${ext}`)
        setMessage('Grabación en vivo descargada.')
      }
    } catch (e) {
      setRecording(false)
      setMessage((e as Error).message)
    }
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

  const exportSong = async () => {
    if (!arrangement) return
    const name = `electro-gen-${song.genre}-${song.bpm}bpm-${minutes}min.wav`
    const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
    let writable: Awaited<ReturnType<SaveFileHandle['createWritable']>> | null = null
    if (picker) {
      try {
        // Escribe directo al disco: una hora de audio no cabe cómoda en memoria.
        const handle = await picker({ suggestedName: name, types: [{ description: 'Audio WAV', accept: { 'audio/wav': ['.wav'] } }] })
        writable = await handle.createWritable()
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        writable = null
      }
    }
    if (!writable && songRenderFrames(song, arrangement) * 4 > 300e6) {
      const mb = Math.round((songRenderFrames(song, arrangement) * 4) / 1e6)
      // Sin escritura directa a disco el WAV entero vive en memoria hasta descargarse.
      if (!window.confirm(`Este navegador no puede escribir directo al disco: el WAV (${mb} MB) se armará en memoria antes de descargarse. ¿Continuar?`)) return
    }
    const parts: BlobPart[] = []
    const controller = new AbortController()
    abortRef.current = controller
    setExporting(true)
    setProgress(0)
    try {
      await (await loadAudio()).renderSongWav(song, arrangement, {
        signal: controller.signal,
        onProgress: setProgress,
        write: async (chunk) => {
          if (writable) await writable.write(chunk)
          else parts.push(chunk)
        },
      })
      if (writable) await writable.close()
      else download(new Blob(parts, { type: 'audio/wav' }), name)
      setMessage(`Canción exportada: ${formatTime(arrangementSeconds(arrangement, song.bpm))}.`)
    } catch (e) {
      await writable?.abort().catch(() => {})
      setMessage((e as Error).name === 'AbortError' ? 'Exportación cancelada.' : `No se pudo exportar: ${(e as Error).message}`)
    } finally {
      abortRef.current = null
      setExporting(false)
      setProgress(null)
    }
  }

  const exportWav = async () => {
    if (mode === 'song') return exportSong()
    setExporting(true)
    try {
      const blob = await (await loadAudio()).renderWav(song)
      download(blob, `electro-gen-${song.genre}-${song.bpm}bpm.wav`)
      setMessage('WAV exportado (2 vueltas del loop).')
    } catch (e) {
      setMessage(`No se pudo exportar: ${(e as Error).message}`)
    } finally {
      setExporting(false)
    }
  }

  const exportMidi = () => {
    try {
      const bytes = songToMidi(song, arrangement)
      const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      download(new Blob([data], { type: 'audio/midi' }), `electro-gen-${song.genre}-${song.seed}.mid`)
      setMessage('Archivo MIDI exportado.')
    } catch (e) {
      setMessage(`No se pudo exportar MIDI: ${(e as Error).message}`)
    }
  }

  const refreshLibrary = () => {
    setLibraryEntries(listSongs(window.localStorage))
    setHistoryEntries(listSongs(window.localStorage, 'history'))
  }

  const saveToLibrary = () => {
    try {
      saveLibrarySong(window.localStorage, song, { mode, minutes: mode === 'song' ? minutes : null, arrangement: arrangement ?? undefined })
      refreshLibrary()
      setMessage('Canción guardada en la biblioteca.')
    } catch (e) {
      setMessage(`No se pudo guardar: ${(e as Error).message}`)
    }
  }

  const openLibraryEntry = (entry: LibraryEntry) => {
    try {
      const loaded = songFromJson(entry.song)
      engineRef.current?.seek(0)
      setPosition(null)
      setSong(loaded)
      setSelectedGenre(loaded.genre)
      setMode(entry.mode)
      if (entry.minutes !== null) setMinutes(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, entry.minutes)))
      setCustomArrangement(entry.arrangement ?? null)
      setSelectedSection(null)
      setLibraryOpen(false)
      setMessage(`Abierta: ${entry.name}.`)
    } catch (e) {
      setMessage(e instanceof SongFormatError ? e.message : 'No se pudo abrir la canción guardada.')
    }
  }

  const exportStemsAction = async () => {
    const controller = new AbortController()
    abortRef.current = controller
    setExporting(true)
    setProgress(0)
    try {
      await (await import('./audio/stems')).exportStems(song, arrangement, { signal: controller.signal, onProgress: setProgress })
      setMessage('Stems exportados.')
    } catch (e) {
      setMessage((e as Error).name === 'AbortError' ? 'Exportación cancelada.' : `No se pudieron exportar los stems: ${(e as Error).message}`)
    } finally {
      abortRef.current = null
      setExporting(false)
      setProgress(null)
    }
  }

  const copyShareLink = async () => {
    const url = new URL(window.location.href)
    try {
      const encodedArrangement = customArrangement ? await encodeArrangement(customArrangement) : undefined
      url.hash = encodeShare({ genre: song.genre, seed: song.seed, era: song.synth.era, mode: customArrangement ? 'song' : mode, minutes: customArrangement?.minutes ?? minutes }, encodedArrangement)
      const omitted = Boolean(customArrangement && !decodeShare(url.hash)?.arr)
      await navigator.clipboard.writeText(url.toString())
      setMessage(omitted ? 'Enlace copiado; el mapa editado era demasiado grande y no se incluyó.' : 'Enlace copiado al portapapeles.')
    } catch {
      setMessage('No se pudo copiar el enlace. Comprueba los permisos del navegador.')
    }
  }

  const saveJson = () => {
    const json = mode === 'song' ? JSON.stringify({ ...JSON.parse(songToJson(song)), arrangement: customArrangement ? { ...customArrangement, minutes } : { minutes } }, null, 2) : songToJson(song)
    download(new Blob([json], { type: 'application/json' }), `electro-gen-${song.genre}-${song.seed}.json`)
    setMessage('Patrón guardado en JSON.')
  }

  const loadJson = async (file: File) => {
    try {
      const text = await file.text()
      const loaded = songFromJson(text)
      const arr = (JSON.parse(text) as { arrangement?: { minutes?: unknown } }).arrangement
      const m = typeof arr?.minutes === 'number' && Number.isFinite(arr.minutes) ? Math.round(arr.minutes) : null
      engineRef.current?.seek(0)
      setPosition(null)
      // Un mapa editado guardado en el JSON se recupera tal cual; si no, el arreglo automático.
      setCustomArrangement(parseArrangement(arr))
      setSelectedSection(null)
      setSong(loaded)
      setSelectedGenre(loaded.genre)
      if (m !== null) {
        setMinutes(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, m)))
        setMode('song')
      } else {
        setMode('loop')
      }
      setMessage(`Cargado: ${GENRES[loaded.genre].name}, ${loaded.bpm} BPM.`)
    } catch (e) {
      setMessage(e instanceof SongFormatError ? e.message : 'No se pudo leer el archivo.')
    }
  }

  const songBar = position === null ? null : position / STEPS
  const bar = position === null ? null : Math.floor(position / STEPS) % 4
  const step = position === null ? null : position % STEPS
  const currentSection = arrangement && songBar !== null ? (sectionAt(sectionStarts(arrangement), Math.floor(songBar))?.index ?? null) : null
  const songMB = arrangement ? (songRenderFrames(song, arrangement) * 4) / 1e6 : 0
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

      {/* Estructura: bucle o canción completa */}
      <section aria-label="Estructura" className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Estructura</span>
          <div role="radiogroup" aria-label="Modo de reproducción" className="flex rounded-xl border border-zinc-800 bg-zinc-950/60 p-1">
            {(
              [
                ['loop', 'Bucle de 4 compases'],
                ['song', 'Canción completa'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => changeMode(m)}
                className={['rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors duration-150', mode === m ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'].join(' ')}
                style={mode === m ? { background: accent } : undefined}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === 'song' && (
            <>
              <label className="flex min-w-56 flex-1 items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Duración</span>
                <input
                  type="range"
                  className="fader flex-1"
                  min={MIN_MINUTES}
                  max={MAX_MINUTES}
                  step={1}
                  value={minutes}
                  aria-valuetext={`${minutes} minutos`}
                  style={{ ['--pct' as string]: `${((minutes - MIN_MINUTES) / (MAX_MINUTES - MIN_MINUTES)) * 100}%` }}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                />
                <span className="w-14 text-right font-mono text-sm text-zinc-100">{minutes} min</span>
              </label>
              <div className="flex gap-1">
                {[3, 5, 7, 15, 30, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMinutes(m)}
                    className="h-8 rounded-lg border border-zinc-700 px-2.5 font-mono text-xs text-zinc-300 hover:bg-zinc-800"
                    style={minutes === m ? { borderColor: accent, color: accent } : undefined}
                  >
                    {m}′
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm text-zinc-300">
                <input type="checkbox" checked={randomLength} onChange={(e) => setRandomLength(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
                Duración aleatoria al generar
              </label>
            </>
          )}
        </div>
        {arrangement ? (
          <Timeline
            arrangement={arrangement}
            bpm={song.bpm}
            accent={accent}
            bar={songBar}
            onSeek={seek}
            selected={selectedSection}
            onSelect={setSelectedSection}
            onChangeArrangement={setCustomArrangement}
            isCustom={customArrangement !== null}
            onResetArrangement={() => {
              setCustomArrangement(null)
              setSelectedSection(null)
            }}
          />
        ) : (
          <p className="text-xs text-zinc-500">El patrón se repite sin fin. Cambia a «Canción completa» para generar intro, subidas, drops, breaks y outro con variaciones, de 1 a 60 minutos.</p>
        )}
      </section>

      <LivePanel
        arrangement={arrangement}
        currentSection={currentSection}
        queuedSection={queuedSection}
        quantize={quantize}
        onQuantizeChange={setQuantize}
        onQueueSection={(idx) => engineRef.current?.queueSection(idx, quantize)}
        onCancelQueue={() => engineRef.current?.cancelQueue()}
        performFilter={performFilter}
        onPerformFilterChange={handlePerformFilter}
        recording={recording}
        recordingSeconds={recordingSeconds}
        onToggleRecording={() => void toggleRecording()}
        accent={accent}
      />
      <MidiSettings
        sections={arrangement?.sections ?? []}
        accent={accent}
        onAction={(action) => {
          if (action.type === 'section') engineRef.current?.queueSection(action.index, quantize)
          else handlePerformFilter(action.value)
        }}
      />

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
          {exporting
            ? `Renderizando… ${progress === null ? '' : `${Math.round(progress * 100)}%`}`
            : mode === 'song'
              ? `Descargar canción .wav (~${songMB >= 1000 ? `${(songMB / 1000).toFixed(1)} GB` : `${Math.round(songMB)} MB`})`
              : 'Descargar .wav'}
        </ActionButton>
        <ActionButton onClick={() => void exportStemsAction()} disabled={exporting}>Exportar stems</ActionButton>
        {exporting && progress !== null && (
          <>
            <div className="h-2 w-32 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <div className="h-full rounded-full transition-[width] duration-200" style={{ width: `${progress * 100}%`, background: accent }} />
            </div>
            <ActionButton onClick={() => abortRef.current?.abort()}>Cancelar</ActionButton>
          </>
        )}
        <ActionButton onClick={exportMidi}>Descargar .mid</ActionButton>
        <ActionButton onClick={saveJson}>Guardar JSON</ActionButton>
        <ActionButton onClick={saveToLibrary}>Guardar en biblioteca</ActionButton>
        <ActionButton onClick={() => { refreshLibrary(); setLibraryOpen(true) }}>Biblioteca</ActionButton>
        <ActionButton onClick={() => void copyShareLink()}>Copiar enlace</ActionButton>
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

      <Library
        open={libraryOpen}
        songs={libraryEntries}
        history={historyEntries}
        onClose={() => setLibraryOpen(false)}
        onOpen={openLibraryEntry}
        onRename={(id, name) => { renameLibrarySong(window.localStorage, id, name); refreshLibrary() }}
        onDelete={(id) => { deleteLibrarySong(window.localStorage, id); refreshLibrary() }}
        onFavorite={(id) => { toggleLibraryFavorite(window.localStorage, id); refreshLibrary() }}
      />

      <footer className="pt-2 text-center text-xs text-zinc-600">
        Sonido generado en tu navegador con Web Audio y Tone.js, con percusión, palmas, platillos y piano grabados (Versilian Community Sample Library, CC0). Gratis y de código abierto.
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
  ['cowbell', 'Cowbell'],
  ['rim', 'Claves'],
  ['tom', 'Toms (reales)'],
  ['tambourine', 'Pandereta'],
  ['bongo', 'Bongós'],
  ['woodblock', 'Woodblock'],
  ['triangle', 'Triángulo'],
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
  ['upright', 'Contrabajo (real)'],
]
const CHORD_OPTIONS: Opt<Song['synth']['chordSound']> = [
  ['widepad', 'Pad ancho'],
  ['vocal', 'Vocal chops'],
  ['futurepluck', 'Pluck moderno'],
  ['juno', 'Pad Juno'],
  ['rhodes', 'Rhodes'],
  ['grand', 'Piano de cola (real)'],
  ['vibes', 'Vibráfono (real)'],
  ['marimba', 'Marimba (real)'],
  ['strings', 'Cuerdas (reales)'],
  ['brass', 'Metales (reales)'],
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
  ['sax', 'Saxofón tenor (real)'],
  ['marimba', 'Marimba (real)'],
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
