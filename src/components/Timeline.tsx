import { formatTime } from './format'
import {
  arrangementBars,
  duplicateSection,
  moveSection,
  removeSection,
  resizeSection,
  SECTION_LABELS,
  sectionStarts,
  setSectionKind,
  toggleSectionLock,
  type Arrangement,
  type SectionKind,
} from '../music/arrange'

/** Opacidad del color del género según la energía de la sección. */
const ENERGY: Record<SectionKind, number> = { intro: 0.22, groove: 0.5, build: 0.68, drop: 1, break: 0.35, outro: 0.22 }
const KINDS: SectionKind[] = ['intro', 'groove', 'build', 'drop', 'break', 'outro']

interface Props {
  arrangement: Arrangement
  bpm: number
  accent: string
  /** Compás actual (con fracción) o null si está parado. */
  bar: number | null
  onSeek: (bar: number) => void
  selected?: number | null
  onSelect?: (index: number | null) => void
  onChangeArrangement?: (next: Arrangement) => void
  onResetArrangement?: () => void
  isCustom?: boolean
}

/** Mapa de la canción: barra superior para saltar, secciones seleccionables y barra de edición. */
export function Timeline({
  arrangement,
  bpm,
  accent,
  bar,
  onSeek,
  selected = null,
  onSelect,
  onChangeArrangement,
  onResetArrangement,
  isCustom = false,
}: Props) {
  const total = arrangementBars(arrangement)
  const starts = sectionStarts(arrangement)
  const barSeconds = (60 / bpm) * 4
  const current = bar === null ? null : starts.findLast((p) => p.startBar <= bar) ?? null
  const editable = Boolean(onChangeArrangement)
  const selPos = selected !== null && selected >= 0 && selected < starts.length ? starts[selected] : null

  const apply = (next: Arrangement, nextSelected: number | null) => {
    onChangeArrangement?.(next)
    onSelect?.(nextSelected)
  }

  return (
    <div className="flex flex-col gap-2" style={{ ['--accent' as string]: accent }}>
      {/* Carril superior de búsqueda rápida (evita botones anidados dentro de role=slider) */}
      <div
        className="relative h-4 w-full cursor-pointer touch-pan-y select-none overflow-hidden rounded-md border border-zinc-800 bg-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        role="slider"
        tabIndex={0}
        aria-label="Posición en la canción"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, total - 1)}
        aria-valuenow={bar === null ? 0 : Math.floor(bar)}
        aria-valuetext={bar === null ? 'Inicio' : formatTime(bar * barSeconds)}
        title="Clic para saltar a un punto de la canción"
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
        <div
          className="h-full transition-[width] duration-75"
          style={{ width: bar === null ? '0%' : `${Math.min(100, (bar / Math.max(1, total)) * 100)}%`, background: accent, opacity: 0.45 }}
        />
        {bar !== null && (
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-zinc-50 shadow-[0_0_6px_rgba(255,255,255,0.7)]"
            style={{ left: `${Math.min(100, (bar / Math.max(1, total)) * 100)}%` }}
          />
        )}
      </div>

      {/* Mapa de secciones: clic selecciona (Mayús+clic salta directamente) */}
      <div
        className="relative flex h-12 w-full overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950"
        role="group"
        aria-label="Secciones del arreglo"
      >
        {starts.map(({ section, startBar, index }) => {
          const width = (section.bars / Math.max(1, total)) * 100
          const active = current?.index === index
          const isSelected = selected === index
          return (
            <button
              key={index}
              type="button"
              aria-pressed={isSelected}
              aria-label={`${SECTION_LABELS[section.kind]}, ${section.bars} compases${section.locked ? ', bloqueada' : ''}`}
              title={`${SECTION_LABELS[section.kind]} · ${section.bars} compases · ${formatTime(startBar * barSeconds)} (clic: editar · Mayús+clic: saltar)`}
              onClick={(e) => {
                if (e.shiftKey || e.altKey || !editable) {
                  const rect = e.currentTarget.parentElement?.getBoundingClientRect()
                  if (rect && rect.width > 0) {
                    const x = (e.clientX - rect.left) / rect.width
                    onSeek(Math.min(total - 1, Math.max(0, Math.floor(x * total))))
                  } else {
                    onSeek(startBar)
                  }
                  return
                }
                onSelect?.(isSelected ? null : index)
              }}
              className={[
                'relative h-full min-w-0 cursor-pointer border-r border-zinc-950/80 text-left transition-shadow duration-100',
                'focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-50',
                isSelected ? 'z-10 ring-2 ring-inset ring-zinc-50' : '',
              ].join(' ')}
              style={{ width: `${width}%` }}
            >
              <div className="absolute inset-0" style={{ background: accent, opacity: ENERGY[section.kind] * (active ? 1 : 0.72) }} />
              {width > 7 && (
                <span
                  className="absolute left-1.5 top-1 truncate text-[10px] font-bold uppercase tracking-wide text-zinc-950 mix-blend-luminosity"
                  style={{ maxWidth: 'calc(100% - 14px)' }}
                >
                  {section.locked ? '🔒 ' : ''}
                  {SECTION_LABELS[section.kind]}
                </span>
              )}
            </button>
          )
        })}
        {bar !== null && (
          <div
            className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-zinc-50 shadow-[0_0_6px_rgba(255,255,255,0.7)]"
            style={{ left: `${Math.min(100, (bar / Math.max(1, total)) * 100)}%` }}
          />
        )}
      </div>

      {/* Barra de acciones de la sección seleccionada */}
      {editable && selPos && (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/80 p-2 text-xs"
          role="toolbar"
          aria-label={`Editar sección ${selPos.index + 1}: ${SECTION_LABELS[selPos.section.kind]}`}
        >
          <span className="mr-1 font-semibold text-zinc-100">
            #{selPos.index + 1} {SECTION_LABELS[selPos.section.kind]} · {selPos.section.bars}c
          </span>
          <ToolBtn
            label="Mover a la izquierda"
            disabled={selPos.index === 0}
            onClick={() => apply(moveSection(arrangement, selPos.index, selPos.index - 1), selPos.index - 1)}
          >
            ←
          </ToolBtn>
          <ToolBtn
            label="Mover a la derecha"
            disabled={selPos.index >= arrangement.sections.length - 1}
            onClick={() => apply(moveSection(arrangement, selPos.index, selPos.index + 1), selPos.index + 1)}
          >
            →
          </ToolBtn>
          <ToolBtn
            label="Reducir 4 compases"
            disabled={selPos.section.bars <= 4}
            onClick={() => apply(resizeSection(arrangement, selPos.index, selPos.section.bars - 4), selPos.index)}
          >
            −4
          </ToolBtn>
          <ToolBtn
            label="Aumentar 4 compases"
            onClick={() => apply(resizeSection(arrangement, selPos.index, selPos.section.bars + 4), selPos.index)}
          >
            +4
          </ToolBtn>
          <select
            aria-label="Tipo de sección"
            value={selPos.section.kind}
            onChange={(e) => apply(setSectionKind(arrangement, selPos.index, e.target.value as SectionKind), selPos.index)}
            className="h-9 rounded-lg border border-zinc-700 bg-zinc-800 px-2 text-xs text-zinc-100 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {SECTION_LABELS[k]}
              </option>
            ))}
          </select>
          <ToolBtn
            label="Duplicar sección"
            onClick={() => apply(duplicateSection(arrangement, selPos.index), selPos.index + 1)}
          >
            Duplicar
          </ToolBtn>
          <ToolBtn
            label="Borrar sección"
            disabled={arrangement.sections.length <= 1}
            onClick={() => {
              const next = removeSection(arrangement, selPos.index)
              apply(next, Math.min(selPos.index, next.sections.length - 1))
            }}
          >
            Borrar
          </ToolBtn>
          <button
            type="button"
            aria-pressed={Boolean(selPos.section.locked)}
            aria-label={selPos.section.locked ? 'Desbloquear sección' : 'Fijar sección al regenerar'}
            onClick={() => apply(toggleSectionLock(arrangement, selPos.index), selPos.index)}
            className={[
              'h-9 rounded-lg border px-2.5 font-semibold transition-colors',
              selPos.section.locked
                ? 'border-amber-400/70 bg-amber-400/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700',
            ].join(' ')}
          >
            {selPos.section.locked ? '🔒 Fija' : '🔓 Libre'}
          </button>
          <ToolBtn label="Saltar a esta sección" onClick={() => onSeek(selPos.startBar)}>
            Ir aquí
          </ToolBtn>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-500">
        <span>
          {current ? <span className="text-zinc-200">{SECTION_LABELS[current.section.kind]}</span> : 'Listo'}
          {bar !== null && ` · ${formatTime(bar * barSeconds)}`}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <span>
            {arrangement.sections.length} partes · {total} compases · {formatTime(total * barSeconds)}
          </span>
          {isCustom && onResetArrangement && (
            <button
              type="button"
              onClick={onResetArrangement}
              className="rounded-md border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-sans text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700"
            >
              Restaurar automático
            </button>
          )}
        </span>
      </div>
    </div>
  )
}

function ToolBtn({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="h-9 min-w-9 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 font-semibold text-zinc-100 transition-colors hover:bg-zinc-700 disabled:opacity-40"
    >
      {children}
    </button>
  )
}
