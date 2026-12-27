'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  FolderInput,
  MessageSquare,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type { Note, NoteComment, NoteShare, Notebook, NotePermission } from '../lib';
import { NOTE_PERMISSION_LABELS, fmtDateTime } from '../lib';
import {
  wsAddNoteComment,
  wsDeleteNote,
  wsDeleteNoteComment,
  wsGetNote,
  wsMoveNote,
  wsSetNoteShares,
  wsUpdateNote,
} from './actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

const ACCESS_LABELS: Record<string, string> = {
  owner: 'Propietario',
  editor: 'Puede editar',
  commenter: 'Puede comentar',
  viewer: 'Solo lectura',
};

export function NoteEditor({
  noteId,
  operators,
  meId,
  notebooks,
  onClose,
  onChanged,
}: {
  noteId: string;
  operators: { id: string; name: string; email: string }[];
  meId: string;
  notebooks: Notebook[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [note, setNote] = useState<Note | null>(null);
  const [shares, setShares] = useState<NoteShare[]>([]);
  const [comments, setComments] = useState<NoteComment[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [newShareOp, setNewShareOp] = useState('');
  const [newSharePerm, setNewSharePerm] = useState<NotePermission>('viewer');
  const [commentText, setCommentText] = useState('');

  const load = useCallback(async () => {
    const r = await wsGetNote(noteId);
    if (r.ok) {
      setNote(r.data.note);
      setShares(r.data.shares);
      setComments(r.data.comments);
      setTitle(r.data.note.title);
      setContent(r.data.note.content);
      setError('');
    } else {
      setError(r.error);
    }
    setLoading(false);
  }, [noteId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (loading) {
    return (
      <Overlay onClose={onClose}>
        <p className="p-8 text-sm text-muted">Cargando nota…</p>
      </Overlay>
    );
  }
  if (!note) {
    return (
      <Overlay onClose={onClose}>
        <p className="p-8 text-sm text-red-300">{error || 'No se pudo cargar la nota'}</p>
      </Overlay>
    );
  }

  const access = note.my_access ?? 'viewer';
  const canEdit = access === 'owner' || access === 'editor';
  const canComment = access !== 'viewer';
  const isOwner = access === 'owner';
  const dirty = title !== note.title || content !== note.content;
  const currentNoteId = note.id;

  async function save() {
    const r = await wsUpdateNote(currentNoteId, { title, content });
    if (r.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      await load();
      onChanged();
    } else setError(r.error);
  }

  async function applyShares(next: NoteShare[]) {
    const r = await wsSetNoteShares(
      currentNoteId,
      next.map((s) => ({ operator_id: s.operator_id, permission: s.permission })),
    );
    if (r.ok) {
      setShares(next);
      onChanged();
    } else setError(r.error);
  }

  const shareCandidates = operators.filter(
    (o) => o.id !== meId && !shares.some((s) => s.operator_id === o.id),
  );

  return (
    <Overlay onClose={onClose} wide>
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-white/5 px-5 py-4">
        <div className="min-w-0 flex-1">
          {canEdit ? (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-transparent font-display text-xl font-bold text-bone outline-none placeholder:text-muted"
              placeholder="Título de la nota"
            />
          ) : (
            <h2 className="font-display truncate text-xl font-bold text-bone">{note.title}</h2>
          )}
          <p className="mt-1 text-[11px] text-muted">
            {note.owner_name ?? 'Operador'} · actualizada {fmtDateTime(note.updated_at)} ·{' '}
            {ACCESS_LABELS[access]}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {canEdit && dirty && (
            <button type="button" onClick={() => void save()} className="btn btn-primary !min-h-0 !px-3 !py-1.5 !text-xs">
              <Check size={13} /> {saved ? 'Guardado' : 'Guardar'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareOpen((s) => !s)}
            className={`rounded-lg p-2 transition-colors ${shareOpen ? 'bg-white/10 text-bone' : 'text-muted hover:bg-white/5 hover:text-bone'}`}
            title="Compartir"
          >
            <Share2 size={15} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-muted transition-colors hover:bg-white/5 hover:text-bone"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {error && <p className="mx-5 mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}

      {/* Compartir */}
      {shareOpen && (
        <div className="mx-5 mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-bone">
            <Share2 size={13} /> Compartida con
          </p>
          <div className="space-y-2">
            {shares.map((s) => (
              <div key={s.operator_id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-bone">
                  {s.operator_name ?? s.operator_email}
                </span>
                {isOwner ? (
                  <>
                    <select
                      value={s.permission}
                      onChange={(e) =>
                        void applyShares(
                          shares.map((x) =>
                            x.operator_id === s.operator_id
                              ? { ...x, permission: e.target.value as NotePermission }
                              : x,
                          ),
                        )
                      }
                      className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
                    >
                      {(Object.keys(NOTE_PERMISSION_LABELS) as NotePermission[]).map((p) => (
                        <option key={p} value={p}>
                          {NOTE_PERMISSION_LABELS[p]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void applyShares(shares.filter((x) => x.operator_id !== s.operator_id))
                      }
                      className="rounded-lg p-1 text-muted hover:text-red-300"
                      title="Quitar acceso"
                    >
                      <UserMinus size={14} />
                    </button>
                  </>
                ) : (
                  <span className="text-xs text-muted">{NOTE_PERMISSION_LABELS[s.permission]}</span>
                )}
              </div>
            ))}
            {!shares.length && <p className="text-xs text-muted">Solo tú puedes ver esta nota.</p>}
          </div>
          {isOwner && shareCandidates.length > 0 && (
            <div className="mt-3 flex gap-2">
              <select
                value={newShareOp}
                onChange={(e) => setNewShareOp(e.target.value)}
                className="flex-1 rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
              >
                <option value="">Agregar persona…</option>
                {shareCandidates.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              <select
                value={newSharePerm}
                onChange={(e) => setNewSharePerm(e.target.value as NotePermission)}
                className="rounded-lg border border-space-border bg-space-deep px-2 py-1.5 text-xs text-bone"
              >
                {(Object.keys(NOTE_PERMISSION_LABELS) as NotePermission[]).map((p) => (
                  <option key={p} value={p}>
                    {NOTE_PERMISSION_LABELS[p]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!newShareOp}
                onClick={async () => {
                  const op = operators.find((o) => o.id === newShareOp);
                  if (!op) return;
                  await applyShares([
                    ...shares,
                    {
                      note_id: note.id,
                      operator_id: op.id,
                      permission: newSharePerm,
                      operator_name: op.name,
                      operator_email: op.email,
                    },
                  ]);
                  setNewShareOp('');
                }}
                className="btn btn-secondary !min-h-0 !px-2.5 !py-1.5 !text-xs"
              >
                <UserPlus size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mover a cuaderno */}
      {canEdit && notebooks.length > 0 && (
        <div className="mx-5 mt-3 flex items-center gap-2 text-xs text-muted">
          <FolderInput size={13} />
          <span>Cuaderno:</span>
          <select
            value={note.notebook_id ?? ''}
            onChange={async (e) => {
              const r = await wsMoveNote(note.id, e.target.value || null);
              if (r.ok) {
                await load();
                onChanged();
              } else setError(r.error);
            }}
            className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
          >
            <option value="">Sin cuaderno</option>
            {notebooks.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Contenido */}
      <div className="flex-1 overflow-y-auto p-5">
        {canEdit ? (
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Escribe aquí…"
            className={`${inputCls} min-h-[16rem] font-mono text-[13px] leading-relaxed`}
          />
        ) : (
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-bone">
            {note.content || <span className="text-muted">Nota vacía.</span>}
          </div>
        )}

        {/* Comentarios */}
        <div className="mt-6 border-t border-white/5 pt-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-bone">
            <MessageSquare size={13} /> Retroalimentación ({comments.length})
          </p>
          <div className="space-y-3">
            {comments.map((c) => (
              <div key={c.id} className="group flex gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-muted">
                    <span className="font-semibold text-bone">{c.author_name ?? 'Operador'}</span>
                    {' · '}
                    {fmtDateTime(c.created_at)}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-white/5 px-3 py-2 text-sm text-bone">
                    {c.body}
                  </p>
                </div>
                {(c.author_id === meId || isOwner) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await wsDeleteNoteComment(c.id);
                      await load();
                    }}
                    className="self-start rounded p-1 text-muted opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100"
                    title="Eliminar comentario"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
            {!comments.length && <p className="text-xs text-muted">Sin comentarios todavía.</p>}
          </div>
          {canComment && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const text = commentText.trim();
                if (!text) return;
                const r = await wsAddNoteComment(note.id, text);
                if (r.ok) {
                  setCommentText('');
                  await load();
                  onChanged();
                } else setError(r.error);
              }}
              className="mt-3 flex gap-2"
            >
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Escribe un comentario…"
                className={inputCls}
              />
              <button type="submit" className="btn btn-secondary !min-h-0 !px-3 !py-2 !text-xs">
                Comentar
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Footer */}
      {isOwner && (
        <div className="flex justify-end border-t border-white/5 px-5 py-3">
          <button
            type="button"
            onClick={async () => {
              if (confirm(`¿Eliminar la nota "${note.title}"? Esta acción no se puede deshacer.`)) {
                const r = await wsDeleteNote(note.id);
                if (r.ok) {
                  onChanged();
                  onClose();
                } else setError(r.error);
              }
            }}
            className="btn btn-secondary !min-h-0 !px-3 !py-1.5 !text-xs !text-red-300"
          >
            <Trash2 size={13} /> Eliminar nota
          </button>
        </div>
      )}
    </Overlay>
  );
}

function Overlay({
  children,
  onClose,
  wide = false,
}: {
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={`glass-card flex max-h-[85dvh] w-full flex-col overflow-hidden ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
