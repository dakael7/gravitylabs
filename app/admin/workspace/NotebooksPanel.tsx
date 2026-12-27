'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  NotebookPen,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Note, Notebook, NotebookPermission } from '../lib';
import { fmtDateTime } from '../lib';
import { NoteEditor } from './NoteEditor';
import {
  wsCreateNotebook,
  wsCreateNote,
  wsDeleteNotebook,
  wsListNotebooks,
  wsListNotes,
  wsSetNotebookMembers,
  wsUpdateNotebook,
} from './actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

const PERM_LABELS: Record<string, string> = {
  owner: 'Propietario',
  editor: 'Puede editar',
  viewer: 'Solo lectura',
};

export function NotebooksPanel({
  operators,
  meId,
}: {
  operators: { id: string; name: string; email: string }[];
  meId: string;
}) {
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await wsListNotebooks();
    if (r.ok) setNotebooks(r.data);
    else setError(r.error);
    setLoading(false);
  }, []);

  const loadNotes = useCallback(async (nbId: string) => {
    const r = await wsListNotes(nbId);
    if (r.ok) setNotes(r.data);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (!selectedId) return;
    const t = setTimeout(() => void loadNotes(selectedId), 0);
    return () => clearTimeout(t);
  }, [selectedId, loadNotes]);

  const selected = notebooks.find((n) => n.id === selectedId) ?? null;
  const canEditNb = selected?.my_permission === 'owner' || selected?.my_permission === 'editor';
  const isOwner = selected?.my_permission === 'owner';

  return (
    <div className="space-y-4">
      {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {!selectedId ? (
        <>
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted">
              Cuadernos para agrupar notas y compartirlas con el equipo.
            </p>
            <button
              type="button"
              onClick={() => setShowNew((s) => !s)}
              className="btn btn-primary !min-h-0 !px-3 !py-2 !text-xs"
            >
              <Plus size={14} /> Nuevo cuaderno
            </button>
          </div>

          {showNew && (
            <NewNotebookForm
              operators={operators.filter((o) => o.id !== meId)}
              onClose={() => setShowNew(false)}
              onCreated={(id) => {
                setShowNew(false);
                void load();
                setSelectedId(id);
              }}
            />
          )}

          {loading && <p className="text-sm text-muted">Cargando…</p>}
          {!loading && !notebooks.length && (
            <div className="glass-card p-8 text-center">
              <NotebookPen size={28} className="mx-auto text-muted" />
              <p className="mt-3 text-sm text-muted">
                No tienes cuadernos todavía. Crea uno para organizar notas por proyecto o cliente.
              </p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {notebooks.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => setSelectedId(n.id)}
                className="glass-card glass-card-hover p-4 text-left"
              >
                <div className="flex items-start justify-between gap-2">
                  <NotebookPen size={18} className="mt-0.5 shrink-0 text-indigo-300" />
                  <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-muted">
                    {PERM_LABELS[n.my_permission ?? 'viewer']}
                  </span>
                </div>
                <p className="mt-2 truncate font-display text-sm font-bold text-bone">{n.title}</p>
                {n.description && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted">{n.description}</p>
                )}
                <p className="mt-3 flex items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1">
                    <StickyNote size={11} /> {n.note_count ?? 0} notas
                  </span>
                  <span className="flex items-center gap-1">
                    <Users size={11} /> {(n.members?.length ?? 0) + 1}
                  </span>
                  <span className="ml-auto">{fmtDateTime(n.updated_at).split(',')[0]}</span>
                </p>
              </button>
            ))}
          </div>
        </>
      ) : (
        selected && (
          <NotebookDetail
            notebook={selected}
            notes={notes}
            operators={operators}
            meId={meId}
            canEdit={!!canEditNb}
            isOwner={!!isOwner}
            onBack={() => setSelectedId(null)}
            onChanged={() => {
              void loadNotes(selected.id);
              void load();
            }}
            onEditNote={(id) => setEditingNoteId(id)}
          />
        )
      )}

      {editingNoteId && (
        <NoteEditor
          noteId={editingNoteId}
          operators={operators}
          meId={meId}
          notebooks={notebooks}
          onClose={() => setEditingNoteId(null)}
          onChanged={() => {
            if (selectedId) void loadNotes(selectedId);
            void load();
          }}
        />
      )}
    </div>
  );
}

// ---------- Formulario nuevo cuaderno ----------

function NewNotebookForm({
  operators,
  onClose,
  onCreated,
}: {
  operators: { id: string; name: string; email: string }[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [members, setMembers] = useState<Map<string, NotebookPermission>>(new Map());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function create() {
    setBusy(true);
    setErr('');
    const r = await wsCreateNotebook({
      title,
      description: desc,
      members: [...members.entries()].map(([operator_id, permission]) => ({
        operator_id,
        permission,
      })),
    });
    setBusy(false);
    if (r.ok) onCreated(r.data.id);
    else setErr(r.error);
  }

  return (
    <div className="glass-card space-y-3 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nuevo cuaderno</p>
        <button type="button" onClick={onClose} className="text-muted hover:text-bone">
          <X size={14} />
        </button>
      </div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Título (ej. Cliente Ferretería El Tornillo)"
        className={inputCls}
      />
      <input
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="Descripción (opcional)"
        className={inputCls}
      />
      {operators.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Compartir con
          </p>
          <div className="max-h-36 space-y-1 overflow-y-auto">
            {operators.map((o) => {
              const perm = members.get(o.id);
              return (
                <div key={o.id} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-white/5">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-bone">
                    <input
                      type="checkbox"
                      checked={!!perm}
                      onChange={(e) => {
                        const next = new Map(members);
                        if (e.target.checked) next.set(o.id, 'viewer');
                        else next.delete(o.id);
                        setMembers(next);
                      }}
                    />
                    <span className="truncate">{o.name}</span>
                  </label>
                  {perm && (
                    <select
                      value={perm}
                      onChange={(e) => {
                        const next = new Map(members);
                        next.set(o.id, e.target.value as NotebookPermission);
                        setMembers(next);
                      }}
                      className="rounded-lg border border-space-border bg-space-deep px-1.5 py-0.5 text-[11px] text-bone"
                    >
                      <option value="viewer">Ver</option>
                      <option value="editor">Editar</option>
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {err && <p className="text-xs text-red-300">{err}</p>}
      <button
        type="button"
        onClick={() => void create()}
        disabled={busy || !title.trim()}
        className="btn btn-primary w-full !min-h-0 !py-2 !text-xs"
      >
        Crear cuaderno
      </button>
    </div>
  );
}

// ---------- Detalle del cuaderno ----------

function NotebookDetail({
  notebook,
  notes,
  operators,
  meId,
  canEdit,
  isOwner,
  onBack,
  onChanged,
  onEditNote,
}: {
  notebook: Notebook;
  notes: Note[];
  operators: { id: string; name: string; email: string }[];
  meId: string;
  canEdit: boolean;
  isOwner: boolean;
  onBack: () => void;
  onChanged: () => void;
  onEditNote: (id: string) => void;
}) {
  const [title, setTitle] = useState(notebook.title);
  const [desc, setDesc] = useState(notebook.description);
  const [editingMeta, setEditingMeta] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [newMember, setNewMember] = useState('');
  const [newPerm, setNewPerm] = useState<NotebookPermission>('viewer');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function saveMeta() {
    setBusy(true);
    const r = await wsUpdateNotebook(notebook.id, { title, description: desc });
    setBusy(false);
    if (r.ok) {
      setEditingMeta(false);
      onChanged();
    } else setErr(r.error);
  }

  async function addMember() {
    if (!newMember) return;
    const current = (notebook.members ?? []).map((m) => ({
      operator_id: m.operator_id,
      permission: m.permission,
    }));
    const r = await wsSetNotebookMembers(notebook.id, [
      ...current,
      { operator_id: newMember, permission: newPerm },
    ]);
    if (r.ok) {
      setNewMember('');
      onChanged();
    } else setErr(r.error);
  }

  async function removeMember(operatorId: string) {
    const current = (notebook.members ?? [])
      .filter((m) => m.operator_id !== operatorId)
      .map((m) => ({ operator_id: m.operator_id, permission: m.permission }));
    const r = await wsSetNotebookMembers(notebook.id, current);
    if (r.ok) onChanged();
    else setErr(r.error);
  }

  async function changePerm(operatorId: string, permission: NotebookPermission) {
    const current = (notebook.members ?? []).map((m) => ({
      operator_id: m.operator_id,
      permission: m.operator_id === operatorId ? permission : m.permission,
    }));
    const r = await wsSetNotebookMembers(notebook.id, current);
    if (r.ok) onChanged();
    else setErr(r.error);
  }

  async function createNote() {
    const r = await wsCreateNote({
      title: 'Nueva nota',
      notebookId: notebook.id,
    });
    if (r.ok) {
      onEditNote(r.data.id);
      onChanged();
    } else setErr(r.error);
  }

  const memberCandidates = operators.filter(
    (o) =>
      o.id !== meId &&
      !(notebook.members ?? []).some((m) => m.operator_id === o.id),
  );

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-bone"
      >
        <ArrowLeft size={15} /> Todos los cuadernos
      </button>

      <div className="glass-card p-5">
        {editingMeta && isOwner ? (
          <div className="space-y-2">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} />
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Descripción"
              className={inputCls}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void saveMeta()}
                disabled={busy || !title.trim()}
                className="btn btn-primary !min-h-0 !px-3 !py-1.5 !text-xs"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="btn btn-secondary !min-h-0 !px-3 !py-1.5 !text-xs"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display flex items-center gap-2 text-xl font-bold text-bone">
                <NotebookPen size={18} className="text-indigo-300" /> {notebook.title}
              </h2>
              {notebook.description && (
                <p className="mt-1 text-sm text-muted">{notebook.description}</p>
              )}
              <p className="mt-2 text-[11px] text-muted">
                {PERM_LABELS[notebook.my_permission ?? 'viewer']} · {notebook.note_count ?? notes.length} notas
              </p>
            </div>
            <div className="flex gap-1">
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setEditingMeta(true)}
                  className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bone"
                  title="Editar cuaderno"
                >
                  <Pencil size={15} />
                </button>
              )}
              {isOwner && (
                <button
                  type="button"
                  onClick={async () => {
                    if (confirm(`¿Eliminar el cuaderno "${notebook.title}"? Las notas no se borran.`)) {
                      const r = await wsDeleteNotebook(notebook.id);
                      if (r.ok) onBack();
                      else setErr(r.error);
                    }
                  }}
                  className="rounded-lg p-2 text-muted hover:bg-red-500/10 hover:text-red-300"
                  title="Eliminar cuaderno"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>
        )}
        {err && <p className="mt-2 text-xs text-red-300">{err}</p>}

        {/* Miembros */}
        <div className="mt-4 border-t border-white/5 pt-3">
          <button
            type="button"
            onClick={() => setMembersOpen((s) => !s)}
            className="flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-bone"
          >
            <Users size={13} /> {1 + (notebook.members?.length ?? 0)} miembros
          </button>
          {membersOpen && (
            <div className="mt-2 space-y-1.5">
              <p className="text-xs text-muted">Tú (propietario)</p>
              {(notebook.members ?? []).map((m) => (
                <div key={m.operator_id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-bone">{m.operator_name}</span>
                  {isOwner ? (
                    <>
                      <select
                        value={m.permission}
                        onChange={(e) => void changePerm(m.operator_id, e.target.value as NotebookPermission)}
                        className="rounded-lg border border-space-border bg-space-deep px-1.5 py-0.5 text-[11px] text-bone"
                      >
                        <option value="viewer">Ver</option>
                        <option value="editor">Editar</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void removeMember(m.operator_id)}
                        className="rounded p-1 text-muted hover:text-red-300"
                        title="Quitar"
                      >
                        <UserMinus size={13} />
                      </button>
                    </>
                  ) : (
                    <span className="text-[11px] text-muted">
                      {m.permission === 'editor' ? 'Puede editar' : 'Solo lectura'}
                    </span>
                  )}
                </div>
              ))}
              {isOwner && memberCandidates.length > 0 && (
                <div className="flex gap-2 pt-1">
                  <select
                    value={newMember}
                    onChange={(e) => setNewMember(e.target.value)}
                    className="flex-1 rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
                  >
                    <option value="">Agregar miembro…</option>
                    {memberCandidates.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newPerm}
                    onChange={(e) => setNewPerm(e.target.value as NotebookPermission)}
                    className="rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
                  >
                    <option value="viewer">Ver</option>
                    <option value="editor">Editar</option>
                  </select>
                  <button
                    type="button"
                    disabled={!newMember}
                    onClick={() => void addMember()}
                    className="btn btn-secondary !min-h-0 !px-2.5 !py-1.5 !text-xs"
                  >
                    <UserPlus size={13} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Notas del cuaderno */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-bone">Notas</h3>
        {canEdit && (
          <button
            type="button"
            onClick={() => void createNote()}
            className="btn btn-primary !min-h-0 !px-3 !py-1.5 !text-xs"
          >
            <Plus size={13} /> Nueva nota
          </button>
        )}
      </div>

      {!notes.length && (
        <p className="glass-card p-6 text-center text-sm text-muted">
          Este cuaderno está vacío. {canEdit ? 'Crea la primera nota.' : ''}
        </p>
      )}
      <div className="space-y-2">
        {notes.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => onEditNote(n.id)}
            className="glass-card flex w-full items-center gap-3 p-4 text-left transition-colors hover:border-indigo-primary/40"
          >
            <StickyNote size={16} className="shrink-0 text-indigo-300" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-bone">{n.title}</span>
              <span className="block truncate text-xs text-muted">
                {n.owner_name ?? 'Operador'} · {fmtDateTime(n.updated_at)}
                {!!n.comment_count && ` · ${n.comment_count} comentarios`}
              </span>
            </span>
            <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-muted">
              {n.my_access === 'owner'
                ? 'Propietario'
                : n.my_access === 'editor'
                  ? 'Editar'
                  : n.my_access === 'commenter'
                    ? 'Comentar'
                    : 'Lectura'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
