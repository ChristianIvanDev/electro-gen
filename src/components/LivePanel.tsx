import { useEffect } from 'react'
import { SECTION_LABELS, type Arrangement } from '../music/arrange'
import { formatTime } from './format'

interface Props {
  arrangement: Arrangement | null
  currentSection: number | null
  queuedSection: number | null
  quantize: 'bar' | 'phrase'
  onQuantizeChange: (q: 'bar' | 'phrase') => void
  onQueueSection: (index: number) => void
  onCancelQueue: () => void
  performFilter: number
  onPerformFilterChange: (x: number) => void
  recording: boolean
  recordingSeconds: number
  onToggleRecording: () => void
  accent: string
}

/** Panel de actuación en vivo: disparo de secciones (teclas 1–9), filtro DJ y grabación directa. */
export function LivePanel({
  arrangement,
  currentSection,
  queuedSection,
  quantize,
  onQuantizeChange,
  onQueueSection,
  onCancelQueue,
  performFilter,
  onPerformFilterChange,
  recording,
  recordingSeconds,
  onToggleRecording,
  accent,
}: Props) {
  useEffect(() => {
    if (!arrangement) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return
      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1
        if (idx < arrangement.sections.length) {
          e.preventDefault()
          onQueueSection(idx)
        }
      } else if (e.key === 'Escape' && queuedSection !== null) {
        e.preventDefault()
        onCancelQueue()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [arrangement, queuedSection, onQueueSection, onCancelQueue])

  const filterLabel =
    Math.abs(performFilter) < 0.02
      ? 'Centro (neutro)'
      : performFilter < 0
        ? `LPF ${Math.round(-performFilter * 100)}%`
        : `HPF ${Math.round(performFilter * 100)}%`

  const pct = ((performFilter + 1) / 2) * 100

  return (
    <section
      aria-label="Modo en vivo"
      className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 sm:p-4"
      style={{ ['--accent' as string]: accent }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest text-zinc-500">En vivo</span>
          {arrangement && (
            <div role="radiogroup" aria-label="Cuantización de disparo" className="flex rounded-lg border border-zinc-800 bg-zinc-950/60 p-0.5 text-xs">
              {(
                [
                  ['bar', 'Al compás'],
                  ['phrase', 'Frase (4c)'],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  role="radio"
                  aria-checked={quantize === q}
                  onClick={() => onQuantizeChange(q)}
                  className={[
                    'rounded-md px-2.5 py-1 font-semibold transition-colors',
                    quantize === q ? 'text-zinc-950' : 'text-zinc-400 hover:text-zinc-100',
                  ].join(' ')}
                  style={quantize === q ? { background: accent } : undefined}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {queuedSection !== null && arrangement?.sections[queuedSection] && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 bg-amber-400/15 px-2.5 py-1 text-xs font-semibold text-amber-200">
              En cola: #{queuedSection + 1} {SECTION_LABELS[arrangement.sections[queuedSection].kind]}
              <button
                type="button"
                onClick={onCancelQueue}
                aria-label="Cancelar sección en cola"
                className="ml-1 rounded px-1 text-amber-100 hover:bg-amber-400/30"
              >
                ×
              </button>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-w-52 items-center gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Filtro DJ</span>
            <input
              type="range"
              className="fader w-32 sm:w-40"
              min={-1}
              max={1}
              step={0.01}
              value={performFilter}
              aria-label="Filtro DJ de actuación (doble clic para centrar)"
              aria-valuetext={filterLabel}
              title="Doble clic para volver a 0"
              style={{ ['--pct' as string]: `${pct}%` }}
              onDoubleClick={() => onPerformFilterChange(0)}
              onChange={(e) => onPerformFilterChange(Number(e.target.value))}
            />
            <span className="w-24 font-mono text-xs text-zinc-200">{filterLabel}</span>
          </label>

          <button
            type="button"
            onClick={onToggleRecording}
            aria-pressed={recording}
            className={[
              'inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors',
              recording
                ? 'border-red-400 bg-red-500/20 text-red-100 hover:bg-red-500/30'
                : 'border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
            ].join(' ')}
          >
            <span className={['h-2.5 w-2.5 rounded-full', recording ? 'animate-pulse bg-red-400' : 'bg-red-500'].join(' ')} aria-hidden />
            {recording ? `Detener ${formatTime(recordingSeconds)}` : 'Grabar en vivo'}
          </button>
        </div>
      </div>

      {arrangement ? (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-9" role="group" aria-label="Disparar sección">
          {arrangement.sections.map((sec, idx) => {
            const active = currentSection === idx
            const queued = queuedSection === idx
            const hotkey = idx < 9 ? idx + 1 : null
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onQueueSection(idx)}
                aria-pressed={active || queued}
                aria-label={`Sección ${idx + 1}: ${SECTION_LABELS[sec.kind]}, ${sec.bars} compases${hotkey ? `, tecla ${hotkey}` : ''}`}
                className={[
                  'relative flex h-11 flex-col items-start justify-center rounded-xl border px-2.5 py-1 text-left transition-colors',
                  active
                    ? 'text-zinc-950'
                    : queued
                      ? 'border-amber-400 bg-amber-400/15 text-amber-100'
                      : 'border-zinc-700 bg-zinc-800/80 text-zinc-100 hover:bg-zinc-700',
                ].join(' ')}
                style={active ? { background: accent, borderColor: accent } : undefined}
              >
                <span className="flex w-full items-center justify-between text-xs font-bold">
                  <span className="truncate">{SECTION_LABELS[sec.kind]}</span>
                  {hotkey && (
                    <kbd
                      className={[
                        'ml-1 rounded px-1 font-mono text-[10px]',
                        active ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-900 text-zinc-400',
                      ].join(' ')}
                    >
                      {hotkey}
                    </kbd>
                  )}
                </span>
                <span className={['font-mono text-[10px]', active ? 'text-zinc-900' : 'text-zinc-400'].join(' ')}>
                  {queued ? 'En cola…' : `${sec.bars} comp.`}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          El filtro DJ y la grabación funcionan siempre. Activa «Canción completa» para disparar secciones con las teclas 1–9.
        </p>
      )}
    </section>
  )
}
