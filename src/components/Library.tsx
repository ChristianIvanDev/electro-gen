import { useState } from 'react'
import { songFromJson } from '../music/serialize'
import type { LibraryEntry } from '../music/library'

interface Props {
  open: boolean
  songs: LibraryEntry[]
  history: LibraryEntry[]
  onClose: () => void
  onOpen: (entry: LibraryEntry) => void
  onRename: (id: string, name: string) => void
  onDelete: (id: string) => void
  onFavorite: (id: string) => void
}

export function Library({ open, songs, history, onClose, onOpen, onRename, onDelete, onFavorite }: Props) {
  const [tab, setTab] = useState<'library' | 'history'>('library')
  const [editing, setEditing] = useState<string | null>(null)
  const entries = tab === 'library' ? songs : history
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <aside className="flex h-full w-full max-w-md flex-col border-l border-zinc-700 bg-zinc-950 p-4 shadow-2xl" aria-label="Biblioteca de canciones">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-zinc-100">Biblioteca</h2>
          <button type="button" className="h-10 min-w-10 rounded-lg border border-zinc-700 px-3 text-sm hover:bg-zinc-800" aria-label="Cerrar biblioteca" onClick={onClose}>Cerrar</button>
        </div>
        <div className="mt-4 flex gap-2" role="tablist" aria-label="Canciones guardadas">
          {(['library', 'history'] as const).map((value) => <button key={value} type="button" role="tab" aria-selected={tab === value} className="h-10 flex-1 rounded-lg border border-zinc-700 text-sm" onClick={() => setTab(value)}>{value === 'library' ? 'Guardadas' : 'Historial'}</button>)}
        </div>
        <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
          {entries.length === 0 && <p className="py-8 text-center text-sm text-zinc-500">{tab === 'library' ? 'Aún no guardaste canciones.' : 'Todavía no hay canciones generadas.'}</p>}
          {entries.map((entry) => {
            let details = ''
            try { const song = songFromJson(entry.song); details = `${song.bpm} BPM · semilla ${song.seed}` } catch { /* Los datos dañados se filtran al leer la biblioteca. */ }
            return <article key={entry.id} className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
              {editing === entry.id && tab === 'library' ? <input autoFocus defaultValue={entry.name} aria-label="Nuevo nombre de canción" className="h-10 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm" onKeyDown={(event) => { if (event.key === 'Enter') { onRename(entry.id, event.currentTarget.value); setEditing(null) } if (event.key === 'Escape') setEditing(null) }} onBlur={(event) => { onRename(entry.id, event.currentTarget.value); setEditing(null) }} /> : <p className="truncate font-semibold text-zinc-100">{entry.name}</p>}
              <p className="mt-1 text-xs text-zinc-500">{details}{entry.mode === 'song' && entry.minutes ? ` · ${entry.minutes} min` : ''}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="h-10 rounded-lg bg-zinc-100 px-3 text-sm font-semibold text-zinc-950" aria-label={`Abrir ${entry.name}`} onClick={() => onOpen(entry)}>Abrir</button>
                {tab === 'library' && <>
                  <button type="button" className="h-10 rounded-lg border border-zinc-700 px-3 text-sm" aria-label={`${entry.favorite ? 'Quitar de' : 'Agregar a'} favoritos: ${entry.name}`} onClick={() => onFavorite(entry.id)}>{entry.favorite ? '★' : '☆'}</button>
                  <button type="button" className="h-10 rounded-lg border border-zinc-700 px-3 text-sm" aria-label={`Renombrar ${entry.name}`} onClick={() => setEditing(entry.id)}>Renombrar</button>
                  <button type="button" className="h-10 rounded-lg border border-red-900 px-3 text-sm text-red-300" aria-label={`Borrar ${entry.name}`} onClick={() => onDelete(entry.id)}>Borrar</button>
                </>}
              </div>
            </article>
          })}
        </div>
      </aside>
    </div>
  )
}
