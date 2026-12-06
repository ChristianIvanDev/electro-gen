import { formatTime } from './format'
import { arrangementBars, SECTION_LABELS, sectionStarts, type Arrangement, type SectionKind } from '../music/arrange'

/** Opacidad del color del género según la energía de la sección. */
const ENERGY: Record<SectionKind, number> = { intro: 0.22, groove: 0.5, build: 0.68, drop: 1, break: 0.35, outro: 0.22 }

interface Props {
  arrangement: Arrangement
  bpm: number
  accent: string
  /** Compás actual (con fracción) o null si está parado. */
  bar: number | null
  onSeek: (bar: number) => void
}

/** Mapa de la canción: secciones proporcionales a su duración, cabezal y clic para saltar. */
export function Timeline({ arrangement, bpm, accent, bar, onSeek }: Props) {
  const total = arrangementBars(arrangement)
  const starts = sectionStarts(arrangement)
  const barSeconds = (60 / bpm) * 4
  const current = bar === null ? null : starts.findLast((p) => p.startBar <= bar) ?? null

  return (
    <div className="flex flex-col gap-1.5" style={{ ['--accent' as string]: accent }}>
      <div
        className="relative flex h-12 w-full cursor-pointer touch-pan-y select-none overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        role="slider"
        tabIndex={0}
        aria-label="Posición en la canción"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, total - 1)}
        aria-valuenow={bar === null ? 0 : Math.floor(bar)}
        aria-valuetext={bar === null ? 'Inicio' : formatTime(bar * barSeconds)}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const x = (e.clientX - rect.left) / rect.width
          onSeek(Math.min(total - 1, Math.max(0, Math.floor(x * total))))
        }}
        onKeyDown={(e) => {
          const at = bar ?? 0
          if (e.key === 'ArrowRight') onSeek(Math.min(total - 1, Math.floor(at) + 8))
          else if (e.key === 'ArrowLeft') onSeek(Math.max(0, Math.floor(at) - 8))
          else if (e.key === 'Home') onSeek(0)
          else if (e.key === 'End') onSeek(Math.max(0, total - 1))
          else return
          e.preventDefault()
        }}
      >
        {starts.map(({ section, startBar, index }) => {
          const width = (section.bars / total) * 100
          const active = current?.index === index
          return (
            <div
              key={index}
              title={`${SECTION_LABELS[section.kind]} · ${section.bars} compases · ${formatTime(startBar * barSeconds)}`}
              className="relative h-full border-r border-zinc-950/80"
              style={{ width: `${width}%` }}
            >
              <div className="absolute inset-0" style={{ background: accent, opacity: ENERGY[section.kind] * (active ? 1 : 0.75) }} />
              {width > 7 && (
                <span className="absolute left-1.5 top-1 truncate text-[10px] font-bold uppercase tracking-wide text-zinc-950 mix-blend-luminosity" style={{ maxWidth: 'calc(100% - 8px)' }}>
                  {SECTION_LABELS[section.kind]}
                </span>
              )}
            </div>
          )
        })}
        {bar !== null && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-zinc-50 shadow-[0_0_6px_rgba(255,255,255,0.7)]" style={{ left: `${(bar / total) * 100}%` }} />}
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-500">
        <span>
          {current ? <span className="text-zinc-200">{SECTION_LABELS[current.section.kind]}</span> : 'Listo'}
          {bar !== null && ` · ${formatTime(bar * barSeconds)}`}
        </span>
        <span>
          {arrangement.sections.length} partes · {total} compases · {formatTime(total * barSeconds)}
        </span>
      </div>
    </div>
  )
}
