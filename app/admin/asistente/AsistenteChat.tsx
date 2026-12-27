'use client';

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  entrophyDeleteChat,
  entrophyGetChat,
  entrophyListChats,
  entrophyRenameChat,
  type EntrophyChatItem,
} from './actions';

// Entrophy · Asistente IA del panel — chat con conversaciones persistentes.
// Acento verde oliva (#a3b545 / #cfe08a sobre el tema oscuro).

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
}

interface PendingAction {
  name: string;
  args: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'running' | 'done' | 'error';
  result?: string;
}

const ACCENT_LIGHT = '#cfe08a';
const THINKING = [
  'Pensando…',
  'Cristalizando ideas…',
  'Consultando la nebulosa de datos…',
  'Destilando información…',
  'Revisando registros del panel…',
  'Conectando con Supabase…',
  'Procesando tu solicitud…',
  'Buscando en la cartera…',
  'Forjando respuesta…',
  'Casi listo…',
];
const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-[#a3b545]';
const MIN_THINK_MS = 1200;

function EntrophyOrb({ size = 28, thinking = false }: { size?: number; thinking?: boolean }) {
  return (
    <span
      className={`entrophy-orb${thinking ? ' entrophy-orb-thinking' : ''}`}
      style={{ width: size, height: size }}
      aria-hidden
    />
  );
}

export function AsistenteChat({
  compact = false,
  headerExtra,
}: {
  compact?: boolean;
  headerExtra?: ReactNode;
}) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [pending, startTransition] = useTransition();
  const [actions, setActions] = useState<PendingAction[]>([]);
  const [chats, setChats] = useState<EntrophyChatItem[]>([]);
  const [chatsReady, setChatsReady] = useState(false);
  const [chatId, setChatId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  const [loadingChat, setLoadingChat] = useState(false);
  const [thinkIdx, setThinkIdx] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const didInit = useRef(false);
  const lastUserText = useRef<string | null>(null);

  const refreshChats = useCallback(() => {
    entrophyListChats().then((r) => {
      if (r.ok) setChats(r.data);
    });
  }, []);

  const openChat = useCallback((id: string) => {
    setLoadingChat(true);
    setActions([]);
    entrophyGetChat(id).then((r) => {
      if (r.ok) {
        setChatId(id);
        setMessages(r.data.messages);
      }
      setLoadingChat(false);
      if (compact) setSidebarOpen(false);
    });
  }, [compact]);

  // Carga inicial: conversaciones + abrir la más reciente
  useEffect(() => {
    const t = setTimeout(() => {
      entrophyListChats().then((r) => {
        if (!r.ok) return;
        setChats(r.data);
        setChatsReady(true);
        if (!didInit.current) {
          didInit.current = true;
          if (r.data[0]) openChat(r.data[0].id);
        }
      });
    }, 0);
    return () => clearTimeout(t);
  }, [openChat]);

  // Rota las frases del indicador mientras Entrophy "piensa"
  useEffect(() => {
    if (!pending) {
      setThinkIdx(0);
      return;
    }
    const t = setInterval(() => setThinkIdx((i) => (i + 1) % THINKING.length), 2400);
    return () => clearInterval(t);
  }, [pending]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, actions.length]);

  function newChat() {
    setChatId(null);
    setMessages([]);
    setActions([]);
    setInput('');
    if (compact) setSidebarOpen(false);
  }

  function send(text?: string, opts?: { regenerate?: boolean }) {
    const msg = (text ?? input).trim();
    if (!msg || pending) return;
    const regenerate = opts?.regenerate === true;
    const startedAt = Date.now();
    if (!regenerate) {
      setInput('');
      lastUserText.current = msg;
      setMessages((m) => [...m, { role: 'user' as const, text: msg }]);
    }

    startTransition(async () => {
      try {
        const res = await fetch('/api/asistente', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId ?? undefined,
            text: msg,
            ...(regenerate ? { regenerate: true } : {}),
          }),
        });
        const data = await res.json();
        // Tiempo mínimo de "pensando" para que no parpadee el indicador
        const elapsed = Date.now() - startedAt;
        if (elapsed < MIN_THINK_MS) {
          await new Promise((r) => setTimeout(r, MIN_THINK_MS - elapsed));
        }
        if (!res.ok) {
          const detail = typeof data.detail === 'string' ? ` — ${data.detail}` : '';
          throw new Error(`${data.error ?? 'Error del asistente'}${detail}`);
        }
        if (data.chat_id) setChatId(data.chat_id);
        setMessages((m) => {
          const replyMsg = { role: 'assistant' as const, text: data.reply || '…' };
          if (!regenerate) return [...m, replyMsg];
          // Regeneración: reemplaza la última respuesta (la que venía enmascarada)
          const copy = [...m];
          if (copy.length && copy[copy.length - 1].role === 'assistant') copy.pop();
          return [...copy, replyMsg];
        });
        if (data.pending_actions?.length) {
          setActions((a) => [
            ...a,
            ...data.pending_actions.map((p: { name: string; args: Record<string, unknown>; summary: string }) => ({
              ...p,
              status: 'pending' as const,
            })),
          ]);
        }
        refreshChats();
      } catch (err) {
        setMessages((m) => [
          ...m,
          { role: 'assistant', text: `⚠️ ${err instanceof Error ? err.message : 'Error al contactar a Entrophy'}` },
        ]);
      }
    });
  }

  function confirmAction(idx: number, totp: string) {
    const action = actions[idx];
    if (!action || action.status !== 'pending') return;
    setActions((a) => a.map((x, i) => (i === idx ? { ...x, status: 'running' } : x)));
    startTransition(async () => {
      try {
        const res = await fetch('/api/asistente', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            confirm: { name: action.name, args: action.args },
            totp_code: totp,
            chat_id: chatId ?? undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || data.ok === false) {
          const msg = data.error ?? 'La acción falló';
          setActions((a) =>
            a.map((x, i) => (i === idx ? { ...x, status: 'error', result: msg } : x)),
          );
          setMessages((m) => [...m, { role: 'assistant', text: `❌ ${msg}` }]);
          return;
        }
        setActions((a) => a.map((x, i) => (i === idx ? { ...x, status: 'done' } : x)));
        // Tras desbloquear datos sensibles, repetimos la última consulta
        // para que la respuesta llegue con los datos completos.
        if (action.name === 'ver_datos_sensibles' && lastUserText.current) {
          setTimeout(() => send(lastUserText.current ?? undefined, { regenerate: true }), 600);
        }
        setMessages((m) => [
          ...m,
          {
            role: 'assistant',
            text: `✅ Acción completada: ${action.summary}\n\n${JSON.stringify(data.result ?? {}, null, 2)}`,
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error de red';
        setActions((a) => a.map((x, i) => (i === idx ? { ...x, status: 'error', result: msg } : x)));
      }
    });
  }

  const suggestions = [
    '¿Cómo va el panel hoy?',
    '¿Qué licencias vencen pronto?',
    'Muéstrame la cobranza pendiente',
    '¿Qué recuerdas de mí?',
  ];

  const sidebar = (
    <ConversationsSidebar
      chats={chats}
      chatsReady={chatsReady}
      activeId={chatId}
      onSelect={(id) => {
        openChat(id);
      }}
      onNew={newChat}
      onDelete={async (id) => {
        const r = await entrophyDeleteChat(id);
        if (r.ok) {
          setChats((c) => c.filter((x) => x.id !== id));
          if (chatId === id) newChat();
        }
      }}
      onRename={async (id, title) => {
        const r = await entrophyRenameChat(id, title);
        if (r.ok) refreshChats();
      }}
    />
  );

  return (
    <div
      className={`relative flex h-full min-h-0 overflow-hidden ${
        compact ? '' : 'entrophy-panel entrophy-bleed'
      }`}
    >
      {/* Sidebar estático: transición de ancho (página, desktop) */}
      {!compact && (
        <div
          className={`hidden shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out md:flex ${
            sidebarOpen ? 'w-56' : 'w-0'
          }`}
        >
          <div className="w-56 shrink-0">{sidebar}</div>
        </div>
      )}
      {/* Sidebar overlay con slide (widget, todas las pantallas) */}
      {compact && (
        <div
          className={`absolute inset-0 z-30 flex transition-opacity duration-300 ${
            sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            className={`flex w-60 max-w-[85%] flex-col shadow-2xl transition-transform duration-300 ease-in-out ${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {sidebar}
          </div>
          <button
            type="button"
            aria-label="Cerrar conversaciones"
            onClick={() => setSidebarOpen(false)}
            className={`flex-1 bg-black/50 transition-opacity duration-300 ${
              sidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
      )}
      {/* Sidebar overlay con slide (página, solo móvil) */}
      {!compact && (
        <div
          className={`absolute inset-0 z-30 flex transition-opacity duration-300 md:hidden ${
            sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            className={`flex w-60 max-w-[85%] flex-col shadow-2xl transition-transform duration-300 ease-in-out ${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {sidebar}
          </div>
          <button
            type="button"
            aria-label="Cerrar conversaciones"
            onClick={() => setSidebarOpen(false)}
            className={`flex-1 bg-black/50 transition-opacity duration-300 ${
              sidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
      )}

      {/* Chat */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <div className="relative z-[1] flex items-center gap-3 border-b border-[#a3b545]/15 px-4 py-3">
          <button
            type="button"
            onClick={() => setSidebarOpen((s) => !s)}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
            title="Conversaciones"
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <EntrophyOrb />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-bold" style={{ color: ACCENT_LIGHT }}>
              Entrophy
            </p>
            <p className="truncate text-[11px] text-muted">
              {loadingChat ? 'Abriendo…' : chats.find((c) => c.id === chatId)?.title ?? 'Nueva conversación'}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {pending && (
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <i className="entrophy-dot" style={{ width: 5, height: 5 }} />
                procesando…
              </span>
            )}
            {headerExtra}
          </div>
        </div>

        {/* Mensajes */}
        <div className="entrophy-messages flex-1 space-y-3 overflow-y-auto p-4">
          {loadingChat && (
            <div className="space-y-3 py-2">
              <div className="entrophy-shimmer h-10 w-2/3" />
              <div className="entrophy-shimmer ml-auto h-10 w-1/2" />
              <div className="entrophy-shimmer h-14 w-3/5" />
            </div>
          )}
          {!loadingChat && messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <EntrophyOrb size={56} />
              <div>
                <p className="font-display text-lg font-bold text-bone">Hola, soy Entrophy</p>
                <p className="mt-1 max-w-xs text-sm text-muted">
                  Puedo consultar licencias, clientes, cotizaciones, cobranza y el workspace del
                  equipo — y ejecutar acciones por ti (las críticas te pedirán tu TOTP).
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-space-border px-3 py-1.5 text-xs text-muted transition-colors hover:border-[#a3b545]/60 hover:text-bone"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={`flex ${m.role === 'user' ? 'justify-end entrophy-msg-user' : 'justify-start entrophy-msg-ai-in'}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'whitespace-pre-wrap bg-indigo-primary/25 text-bone'
                    : 'entrophy-msg-ai text-bone'
                }`}
              >
                {m.role === 'user' ? (
                  m.text
                ) : (
                  <div className="entrophy-md">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                      {m.text}
                    </ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Indicador de pensamiento */}
          {pending && (
            <div className="flex justify-start entrophy-msg-ai-in">
              <div className="entrophy-msg-ai entrophy-thinking flex items-center gap-2.5 rounded-2xl px-4 py-3">
                <EntrophyOrb size={22} thinking />
                <span key={thinkIdx} className="entrophy-think-text min-w-[9rem] text-xs text-muted">
                  {THINKING[thinkIdx]}
                </span>
                <span className="flex items-center gap-1">
                  <i className="entrophy-dot" />
                  <i className="entrophy-dot" />
                  <i className="entrophy-dot" />
                </span>
              </div>
            </div>
          )}

          {/* Acciones críticas pendientes de confirmación */}
          {actions.map((a, i) =>
            a.status === 'done' ? (
              <div key={`done-${i}`} className="flex justify-start">
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
                  ✓ {a.summary}
                </div>
              </div>
            ) : a.status === 'error' ? (
              <div key={`err-${i}`} className="flex justify-start">
                <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2 text-xs text-red-300">
                  ✗ {a.summary} — {a.result}
                </div>
              </div>
            ) : (
              <CriticalCard key={`pend-${i}`} action={a} onConfirm={(code) => confirmAction(i, code)} />
            ),
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="relative z-[1] flex gap-2 border-t border-[#a3b545]/15 p-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Pregúntale a Entrophy…"
            className={inputCls}
            disabled={pending}
          />
          <button type="submit" disabled={pending || !input.trim()} className="btn entrophy-send !px-3 !border-0">
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}

// ---------- Renderizado Markdown (GFM: tablas, listas, código) ----------

const mdComponents = {
  a: ({ node, ...props }: React.ComponentProps<'a'> & { node?: unknown }) => {
    void node;
    return <a {...props} target="_blank" rel="noreferrer" />;
  },
  table: ({ node, ...props }: React.ComponentProps<'table'> & { node?: unknown }) => {
    void node;
    return (
      <div className="entrophy-table-wrap">
        <table {...props} />
      </div>
    );
  },
};

// ---------- Sidebar de conversaciones ----------

function ConversationsSidebar({
  chats,
  chatsReady,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
}: {
  chats: EntrophyChatItem[];
  chatsReady: boolean;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  return (
    <div className="entrophy-messages flex w-full flex-col border-r border-[#a3b545]/15 bg-black/20">
      <div className="flex items-center justify-between border-b border-[#a3b545]/15 px-3 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Conversaciones</p>
        <button
          type="button"
          onClick={onNew}
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#cfe08a] transition-colors hover:bg-[#a3b545]/10"
        >
          <MessageSquarePlus size={13} /> Nueva
        </button>
      </div>
      <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {!chatsReady ? (
          <>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="entrophy-shimmer h-11 w-full" />
            ))}
          </>
        ) : chats.length === 0 ? (
          <p className="px-2 py-4 text-center text-[11px] text-muted">
            Sin conversaciones todavía.
          </p>
        ) : null}
        {chatsReady && chats.map((c) => (
          <div
            key={c.id}
            className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
              activeId === c.id ? 'bg-[#a3b545]/15' : 'hover:bg-white/5'
            }`}
          >
            {renamingId === c.id ? (
              <input
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter') {
                    await onRename(c.id, renameText);
                    setRenamingId(null);
                  }
                  if (e.key === 'Escape') setRenamingId(null);
                }}
                className="min-w-0 flex-1 rounded border border-[#a3b545]/40 bg-space-deep px-1.5 py-0.5 text-xs text-bone outline-none"
                autoFocus
              />
            ) : (
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                className="min-w-0 flex-1 text-left"
                title={c.preview ?? c.title}
              >
                <p className="truncate text-xs font-medium text-bone">{c.title}</p>
                {c.preview && <p className="truncate text-[10px] text-muted">{c.preview}</p>}
              </button>
            )}
            {renamingId !== c.id && (
              <span className="hidden shrink-0 gap-0.5 group-hover:flex">
                <button
                  type="button"
                  onClick={() => {
                    setRenamingId(c.id);
                    setRenameText(c.title);
                  }}
                  className="rounded p-1 text-muted hover:text-bone"
                  title="Renombrar"
                >
                  <Pencil size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => void onDelete(c.id)}
                  className="rounded p-1 text-muted hover:text-red-300"
                  title="Eliminar"
                >
                  <Trash2 size={11} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function CriticalCard({ action, onConfirm }: { action: PendingAction; onConfirm: (code: string) => void }) {
  const [code, setCode] = useState('');
  return (
    <div className="flex justify-start">
      <div className="entrophy-msg-ai w-full max-w-md rounded-xl border border-[#a3b545]/30 p-4">
        <p className="flex items-center gap-2 text-xs font-semibold" style={{ color: ACCENT_LIGHT }}>
          <ShieldCheck size={14} /> Acción crítica — requiere tu TOTP
        </p>
        <p className="mt-2 text-sm text-bone">{action.summary}</p>
        {action.status === 'running' ? (
          <p className="mt-3 text-xs text-muted">Verificando…</p>
        ) : (
          <div className="mt-3 flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              className={`${inputCls} max-w-[9rem] font-mono tracking-[0.35em]`}
            />
            <button
              type="button"
              disabled={code.length !== 6}
              onClick={() => onConfirm(code)}
              className="btn btn-primary !py-2 !text-xs"
            >
              Confirmar
            </button>
          </div>
        )}
        <p className="mt-2 flex items-center gap-1 text-[11px] text-muted">
          <Sparkles size={11} /> Se ejecuta con tus permisos y queda en auditoría.
        </p>
      </div>
    </div>
  );
}
