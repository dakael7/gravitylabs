'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Search, StickyNote } from 'lucide-react';
import type { Note, Notebook } from '../lib';
import { fmtDateTime } from '../lib';
import { NoteEditor } from './NoteEditor';
import { wsCreateNote, wsListNotebooks, wsListNotes } from './actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

const ACCESS_LABELS: Record<string, string> = {
  owner: 'Propietario',
  editor: 'Puede editar',
  commenter: 'Puede comentar',
  viewer: 'Solo lectura',
};

export function NotesPanel({
  operators,
  meId,
}: {
  operators: { id: string; name: string; email: string }[];
  meId: string;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const load = useCallback(async () => {
    const [n, nb] = await Promise.all([wsListNotes(null), wsListNotebooks()]);
    if (n.ok) setNotes(n.data);
    else setError(n.error);
    if (nb.ok) setNotebooks(nb.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function createNote() {
    const title = newTitle.trim() || 'Nueva nota';
    const r = await wsCreateNote({ title });
    if (r.ok) {
      setCreating(false);
      setNewTitle('');
      setEditingNoteId(r.data.id);
      void load();
    } else setError(r.error);
  }

  const filtered = notes.filter(
    (n) =>
      !search ||
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.content.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar en notas…"
            className={`${inputCls} !pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg p-2 text-muted transition-colors hover:bg-white/5 hover:text-bone"
          title="Actualizar"
        >
          <RefreshCw size={14} />
        </button>
        <button
          type="button"
          onClick={() => setCreating((c) => !c)}
          className="btn btn-primary !min-h-0 !px-3 !py-2 !text-xs"
        >
          <Plus size={14} /> Nueva nota
        </button>
      </div>

      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {creating && (
        <div className="glass-card flex gap-2 p-3">
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void createNote()}
            placeholder="Título de la nota…"
            className={inputCls}
            autoFocus
          />
          <button type="button" onClick={() => void createNote()} className="btn btn-primary !min-h-0 !px-4 !py-2 !text-xs">
            Crear
          </button>
        </div>
      )}

      {loading && <p className="text-sm text-muted">Cargando…</p>}
      {!loading && !filtered.length && (
        <div className="glass-card p-8 text-center">
          <StickyNote size={28} className="mx-auto text-muted" />
          <p className="mt-3 text-sm text-muted">
            {search ? 'Ninguna nota coincide con la búsqueda.' : 'No tienes notas sueltas. Las notas dentro de cuadernos se ven allí.'}
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => setEditingNoteId(n.id)}
            className="glass-card glass-card-hover p-4 text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <StickyNote size={16} className="mt-0.5 shrink-0 text-indigo-300" />
              <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-muted">
                {ACCESS_LABELS[n.my_access ?? 'viewer']}
              </span>
            </div>
            <p className="mt-2 truncate text-sm font-semibold text-bone">{n.title}</p>
            {n.content && (
              <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted">{n.content}</p>
            )}
            <p className="mt-3 flex items-center gap-2 text-[11px] text-muted">
              <span className="truncate">{n.owner_name ?? 'Operador'}</span>
              <span className="ml-auto shrink-0">{fmtDateTime(n.updated_at).split(',')[0]}</span>
              {!!n.comment_count && <span>· {n.comment_count} comentarios</span>}
            </p>
          </button>
        ))}
      </div>

      {editingNoteId && (
        <NoteEditor
          noteId={editingNoteId}
          operators={operators}
          meId={meId}
          notebooks={notebooks}
          onClose={() => setEditingNoteId(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}
