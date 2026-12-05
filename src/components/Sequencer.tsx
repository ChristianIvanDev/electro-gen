import type { Song, Step, TrackId } from '../music/types'
import { TRACK_IDS } from '../music/types'

const LABELS: Record<TrackId, string> = {
  kick: 'Kick',
  clap: 'Clap',
  hats: 'Hats',
  perc: 'Perc',
  bass: 'Bass',
  chords: 'Chords',
  lead: 'Lead',
}

const HINTS: Record<TrackId, string> = {
  kick: 'Clic: paso · Mayús+clic: acento',
  clap: 'Clic: paso · Mayús+clic: acento',
  hats: 'Clic: paso · Mayús+clic: abierto/cerrado',
  perc: 'Clic: paso · Mayús+clic: acento · Rueda: variación',
  bass: 'Clic: paso · Rueda: nota · fila A: acento · fila S: slide',
  chords: 'Clic: paso · Mayús+clic: acento · Rueda: inversión',
  lead: 'Clic: paso · Rueda: nota · fila A: acento · fila S: slide',
}

const MELODIC: TrackId[] = ['bass', 'lead']

interface Props {
  song: Song
  accent: string
  /** Paso que suena ahora (0-15) o null si está parado. */
  playStep: number | null
  onStepChange: (track: TrackId, index: number, patch: Partial<Step>) => void
  onToggle: (track: TrackId, key: 'muted' | 'solo') => void
  onVolume: (track: TrackId, db: number) => void
}

export function Sequencer({ song, accent, playStep, onStepChange, onToggle, onVolume }: Props) {
  return (
    <div className="flex flex-col gap-2" style={{ ['--accent' as string]: accent }}>
      {TRACK_IDS.map((id) => {
        const track = song.tracks[id]
        const melodic = MELODIC.includes(id)
        return (
          <div key={id} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 sm:p-3">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="flex w-32 shrink-0 items-center gap-1.5 lg:w-52">
                <span className="w-14 shrink-0 truncate text-sm font-semibold text-zinc-100" title={HINTS[id]}>
                  {LABELS[id]}
                </span>
                <ToggleButton
                  active={track.muted}
                  onClick={() => onToggle(id, 'muted')}
                  label="M"
                  title={`Silenciar ${LABELS[id]}`}
                  activeClass="bg-red-500/90 text-white border-red-400"
                />
                <ToggleButton
                  active={track.solo}
                  onClick={() => onToggle(id, 'solo')}
                  label="S"
                  title={`Solo de ${LABELS[id]}`}
                  activeClass="bg-yellow-400 text-zinc-900 border-yellow-300"
                />
                <input
                  type="range"
                  className="fader hidden w-16 lg:block"
                  min={-30}
                  max={6}
                  step={1}
                  value={track.volume}
                  aria-label={`Volumen de ${LABELS[id]}`}
                  title={`Volumen: ${track.volume} dB`}
                  style={{ ['--pct' as string]: `${((track.volume + 30) / 36) * 100}%` }}
                  onChange={(e) => onVolume(id, Number(e.target.value))}
                />
              </div>
              <div className="grid flex-1 grid-cols-16 gap-1" role="group" aria-label={`Pasos de ${LABELS[id]}`}>
                {track.steps.map((step, i) => (
                  <StepCell
                    key={i}
                    id={id}
                    step={step}
                    index={i}
                    playing={playStep === i}
                    onChange={(patch) => onStepChange(id, i, patch)}
                  />
                ))}
              </div>
            </div>
            {melodic && (
              <div className="mt-1.5 flex items-center gap-2 sm:gap-3">
                <div className="w-32 shrink-0 text-right text-[10px] uppercase tracking-wider text-zinc-500 lg:w-52">
                  acento · slide
                </div>
                <div className="grid flex-1 grid-cols-16 gap-1">
                  {track.steps.map((step, i) => (
                    <div key={i} className="flex gap-0.5">
                      <MiniToggle
                        on={step.accent}
                        disabled={!step.on}
                        label="A"
                        title={`Acento en paso ${i + 1}`}
                        onClick={() => onStepChange(id, i, { accent: !step.accent })}
                      />
                      <MiniToggle
                        on={step.slide}
                        disabled={!step.on}
                        label="S"
                        title={`Slide en paso ${i + 1}`}
                        onClick={() => onStepChange(id, i, { slide: !step.slide })}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function StepCell({
  id,
  step,
  index,
  playing,
  onChange,
}: {
  id: TrackId
  step: Step
  index: number
  playing: boolean
  onChange: (patch: Partial<Step>) => void
}) {
  const beatStart = index % 4 === 0
  const pitched = id === 'bass' || id === 'lead' || id === 'chords' || id === 'perc'
  const label =
    id === 'hats' && step.on ? (step.degree === 1 ? 'O' : '') : pitched && step.on && step.degree !== 0 ? String(step.degree) : ''

  const handleClick = (e: React.MouseEvent) => {
    if (e.shiftKey && step.on) {
      if (id === 'hats') onChange({ degree: step.degree === 1 ? 0 : 1 })
      else onChange({ accent: !step.accent })
      return
    }
    onChange({ on: !step.on })
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (!pitched || !step.on) return
    const delta = e.deltaY < 0 ? 1 : -1
    onChange({ degree: Math.max(-7, Math.min(14, step.degree + delta)) })
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      onWheel={handleWheel}
      aria-pressed={step.on}
      aria-label={`Paso ${index + 1}${step.on ? ', activo' : ''}${step.accent ? ', acento' : ''}`}
      className={[
        'relative h-9 min-w-0 rounded-md border text-[10px] font-bold tabular-nums transition-[background-color,transform,box-shadow] duration-100 ease-out sm:h-10',
        'active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]',
        step.on
          ? 'border-transparent bg-[var(--accent)] text-zinc-950'
          : beatStart
            ? 'border-zinc-700 bg-zinc-800 hover:bg-zinc-700'
            : 'border-zinc-800 bg-zinc-800/60 hover:bg-zinc-700',
        step.on && step.accent ? 'ring-2 ring-white/80 ring-inset' : '',
        playing ? 'shadow-[0_0_0_2px_#fafafa]' : '',
      ].join(' ')}
    >
      {label}
      {step.on && step.slide && <span className="absolute right-0.5 bottom-0.5 h-1 w-2 rounded-full bg-zinc-950/70" />}
    </button>
  )
}

function ToggleButton({
  active,
  onClick,
  label,
  title,
  activeClass,
}: {
  active: boolean
  onClick: () => void
  label: string
  title: string
  activeClass: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={title}
      aria-label={title}
      className={[
        'h-7 w-7 shrink-0 rounded-md border text-xs font-bold transition-colors duration-100',
        active ? activeClass : 'border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-100',
      ].join(' ')}
    >
      {label}
    </button>
  )
}

function MiniToggle({
  on,
  disabled,
  label,
  title,
  onClick,
}: {
  on: boolean
  disabled: boolean
  label: string
  title: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={on}
      title={title}
      aria-label={title}
      className={[
        'h-5 min-w-0 flex-1 rounded text-[9px] font-bold transition-colors duration-100',
        disabled ? 'cursor-default bg-zinc-900 text-zinc-700' : on ? 'bg-zinc-100 text-zinc-900' : 'bg-zinc-800 text-zinc-500 hover:text-zinc-200',
      ].join(' ')}
    >
      {label}
    </button>
  )
}

