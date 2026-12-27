'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Chat, ChatMessage } from '../lib';
import { fmtDateTime } from '../lib';
import {
  wsAddChatMember,
  wsCreateChat,
  wsDeleteChat,
  wsGetChat,
  wsListChats,
  wsMarkChatRead,
  wsRemoveChatMember,
  wsRenameChat,
  wsSendMessage,
} from './actions';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

function chatTitle(chat: Chat, meId: string) {
  if (chat.name) return chat.name;
  const other = chat.members?.find((m) => m.operator_id !== meId);
  return other?.operator_name ?? 'Chat';
}

export function ChatsPanel({
  operators,
  meId,
}: {
  operators: { id: string; name: string; email: string }[];
  meId: string;
}) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<{ chat: Chat; messages: ChatMessage[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadChats = useCallback(async () => {
    const r = await wsListChats();
    if (r.ok) setChats(r.data);
    else setError(r.error);
    setLoading(false);
  }, []);

  const loadThread = useCallback(async (id: string) => {
    const r = await wsGetChat(id);
    if (r.ok) {
      setThread(r.data);
      void wsMarkChatRead(id);
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => void loadChats(), 0);
    const t = setInterval(() => void loadChats(), 15000);
    return () => {
      clearTimeout(initial);
      clearInterval(t);
    };
  }, [loadChats]);

  useEffect(() => {
    if (!selectedId) return;
    const initial = setTimeout(() => void loadThread(selectedId), 0);
    const t = setInterval(() => void loadThread(selectedId), 8000);
    return () => {
      clearTimeout(initial);
      clearInterval(t);
    };
  }, [selectedId, loadThread]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread?.messages.length]);

  function openChat(id: string) {
    setSelectedId(id);
    setThread(null);
  }

  const others = operators.filter((o) => o.id !== meId);

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      {/* Lista de chats */}
      <div className={`glass-card flex flex-col ${selectedId ? 'hidden lg:flex' : 'flex'}`}>
        <div className="flex items-center justify-between border-b border-white/5 px-4 py-3">
          <h2 className="font-display text-sm font-bold text-bone">Conversaciones</h2>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => void loadChats()}
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
              title="Actualizar"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              onClick={() => setShowNew((s) => !s)}
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
              title="Nuevo chat"
            >
              <MessageSquarePlus size={15} />
            </button>
          </div>
        </div>

        {showNew && (
          <NewChatForm
            operators={others}
            onClose={() => setShowNew(false)}
            onCreated={(id) => {
              setShowNew(false);
              openChat(id);
              void loadChats();
            }}
          />
        )}

        <div className="flex-1 overflow-y-auto">
          {loading && <p className="p-4 text-sm text-muted">Cargando…</p>}
          {error && <p className="p-4 text-sm text-red-300">{error}</p>}
          {!loading && !chats.length && (
            <p className="p-4 text-sm text-muted">
              Sin conversaciones. Crea un chat con tu equipo.
            </p>
          )}
          {chats.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => openChat(c.id)}
              className={`flex w-full items-start gap-3 border-b border-white/5 px-4 py-3 text-left transition-colors hover:bg-white/5 ${
                selectedId === c.id ? 'bg-white/5' : ''
              }`}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-primary/20 text-indigo-300">
                {c.is_group ? (
                  <Users size={15} />
                ) : (
                  <span className="text-xs font-bold">{chatTitle(c, meId).slice(0, 1).toUpperCase()}</span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-bone">{chatTitle(c, meId)}</span>
                  {c.last_message && (
                    <span className="shrink-0 text-[10px] text-muted">
                      {fmtDateTime(c.last_message.created_at).split(',')[0]}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">
                    {c.last_message
                      ? `${c.last_message.author_name ?? ''}: ${c.last_message.body}`
                      : 'Sin mensajes'}
                  </span>
                  {!!c.unread && (
                    <span className="shrink-0 rounded-full bg-indigo-primary px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {c.unread}
                    </span>
                  )}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Hilo */}
      <div className={`glass-card flex flex-col ${selectedId ? 'flex' : 'hidden lg:flex'}`}>
        {!selectedId && (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted">
            Selecciona una conversación o crea una nueva.
          </div>
        )}
        {selectedId && !thread && (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted">
            Cargando conversación…
          </div>
        )}
        {selectedId && thread && (
          <>
            <ChatHeader
              thread={thread}
              meId={meId}
              operators={others}
              onBack={() => setSelectedId(null)}
              onChanged={() => {
                void loadThread(selectedId);
                void loadChats();
              }}
            />
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {thread.messages.length === 0 && (
                <p className="py-8 text-center text-sm text-muted">
                  Aún no hay mensajes. Escribe el primero.
                </p>
              )}
              {thread.messages.map((m) => {
                const mine = m.author_id === meId;
                const showAuthor = thread.chat.is_group && !mine;
                return (
                  <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className="max-w-[75%]">
                      {showAuthor && (
                        <p className="mb-0.5 pl-1 text-[10px] font-semibold text-muted">
                          {m.author_name ?? 'Operador'}
                        </p>
                      )}
                      <div
                        className={`whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          mine
                            ? 'bg-indigo-primary/25 text-bone'
                            : 'border border-white/10 bg-white/5 text-bone'
                        }`}
                      >
                        {m.body}
                      </div>
                      <p className={`mt-0.5 px-1 text-[10px] text-muted ${mine ? 'text-right' : ''}`}>
                        {fmtDateTime(m.created_at)}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
            <ChatComposer
              onSend={async (body) => {
                const r = await wsSendMessage(selectedId, body);
                if (r.ok) {
                  await loadThread(selectedId);
                  void loadChats();
                  return true;
                }
                return r.ok ? true : r.error;
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}

// ---------- Nuevo chat ----------

function NewChatForm({
  operators,
  onClose,
  onCreated,
}: {
  operators: { id: string; name: string; email: string }[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const isGroup = selected.size > 1;

  async function create() {
    setBusy(true);
    setErr('');
    const r = await wsCreateChat({ name: isGroup ? name : undefined, memberIds: [...selected] });
    setBusy(false);
    if (r.ok) onCreated(r.data.id);
    else setErr(r.error);
  }

  return (
    <div className="space-y-3 border-b border-white/5 p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Nuevo chat</p>
        <button type="button" onClick={onClose} className="text-muted hover:text-bone">
          <X size={14} />
        </button>
      </div>
      <div className="max-h-40 space-y-1 overflow-y-auto">
        {operators.map((o) => (
          <label
            key={o.id}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-bone hover:bg-white/5"
          >
            <input
              type="checkbox"
              checked={selected.has(o.id)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(o.id);
                else next.delete(o.id);
                setSelected(next);
              }}
            />
            <span className="truncate">{o.name}</span>
          </label>
        ))}
      </div>
      {isGroup && (
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre del grupo (opcional)"
          className={inputCls}
        />
      )}
      {err && <p className="text-xs text-red-300">{err}</p>}
      <button
        type="button"
        onClick={() => void create()}
        disabled={busy || !selected.size}
        className="btn btn-primary w-full !min-h-0 !py-2 !text-xs"
      >
        {isGroup ? 'Crear grupo' : 'Abrir chat directo'}
      </button>
    </div>
  );
}

// ---------- Header del hilo ----------

function ChatHeader({
  thread,
  meId,
  operators,
  onBack,
  onChanged,
}: {
  thread: { chat: Chat; messages: ChatMessage[] };
  meId: string;
  operators: { id: string; name: string; email: string }[];
  onBack: () => void;
  onChanged: () => void;
}) {
  const { chat } = thread;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(chat.name ?? '');
  const [adding, setAdding] = useState(false);
  const [addId, setAddId] = useState('');
  const isCreator = chat.created_by === meId;

  const memberIds = new Set(chat.members?.map((m) => m.operator_id) ?? []);
  const candidates = operators.filter((o) => !memberIds.has(o.id));

  return (
    <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
      <button
        type="button"
        onClick={onBack}
        className="rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-bone lg:hidden"
      >
        <ArrowLeft size={16} />
      </button>
      <div className="min-w-0 flex-1">
        {renaming ? (
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === 'Enter') {
                await wsRenameChat(chat.id, name);
                setRenaming(false);
                onChanged();
              }
              if (e.key === 'Escape') setRenaming(false);
            }}
            className={`${inputCls} !py-1 text-sm`}
            autoFocus
          />
        ) : (
          <p className="truncate text-sm font-bold text-bone">{chatTitle(chat, meId)}</p>
        )}
        <div className="truncate text-[11px] text-muted">
          {chat.members?.map((m) => (
            <span key={m.operator_id} className="mr-1 inline-flex items-center gap-0.5">
              {m.operator_name}
              {m.operator_id !== meId && (
                <button
                  type="button"
                  title="Quitar del chat"
                  className="text-muted/60 hover:text-red-300"
                  onClick={async () => {
                    await wsRemoveChatMember(chat.id, m.operator_id);
                    onChanged();
                  }}
                >
                  <X size={10} />
                </button>
              )}
            </span>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1">
        {isCreator && chat.is_group && !renaming && (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            className="rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-bone"
            title="Renombrar"
          >
            <Pencil size={14} />
          </button>
        )}
        {adding ? (
          <span className="flex items-center gap-1">
            <select
              value={addId}
              onChange={(e) => setAddId(e.target.value)}
              className="rounded-lg border border-space-border bg-space-deep px-2 py-1 text-xs text-bone"
            >
              <option value="">Agregar…</option>
              {candidates.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!addId}
              onClick={async () => {
                await wsAddChatMember(chat.id, addId);
                setAdding(false);
                setAddId('');
                onChanged();
              }}
              className="btn btn-primary !min-h-0 !px-2 !py-1 !text-[11px]"
            >
              OK
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-lg p-1.5 text-muted hover:bg-white/5 hover:text-bone"
            title="Agregar miembro"
          >
            <UserPlus size={14} />
          </button>
        )}
        {isCreator && (
          <button
            type="button"
            onClick={async () => {
              if (confirm('¿Eliminar esta conversación para todos?')) {
                await wsDeleteChat(chat.id);
                onBack();
                onChanged();
              }
            }}
            className="rounded-lg p-1.5 text-muted hover:bg-red-500/10 hover:text-red-300"
            title="Eliminar chat"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- Composer ----------

function ChatComposer({ onSend }: { onSend: (body: string) => Promise<true | string> }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setErr('');
    const r = await onSend(body);
    setSending(false);
    if (r === true) setText('');
    else setErr(r);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="border-t border-white/5 p-3"
    >
      {err && <p className="mb-2 text-xs text-red-300">{err}</p>}
      <div className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Escribe un mensaje…"
          className={inputCls}
          disabled={sending}
        />
        <button type="submit" disabled={sending || !text.trim()} className="btn btn-primary !px-3">
          <Send size={15} />
        </button>
      </div>
    </form>
  );
}
