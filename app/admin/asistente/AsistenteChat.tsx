'use client';

import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { Send, Sparkles, ShieldCheck } from 'lucide-react';

// Entrophy · Asistente IA del panel — cliente de chat.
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
  const bottomRef = useRef<HTMLDivElement>(null);
  const [thinkIdx, setThinkIdx] = useState(0);
  const storageKey = compact ? 'entrophy-chat-widget' : 'entrophy-chat-page';

  // Rota las frases del indicador mientras Entrophy "piensa"
  useEffect(() => {
    if (!pending) {
      setThinkIdx(0);
      return;
    }
    const t = setInterval(() => setThinkIdx((i) => (i + 1) % THINKING.length), 2200);
    return () => clearInterval(t);
  }, [pending]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) setMessages(JSON.parse(saved).slice(-30));
    } catch {
      // ignore
    }
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, storageKey]);

  function send(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || pending) return;
    setInput('');
    const next = [...messages, { role: 'user' as const, text: msg }];
    setMessages(next);

    startTransition(async () => {
      try {
        const res = await fetch('/api/asistente', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: next }),
        });
        const data = await res.json();
        if (!res.ok) {
          const detail = typeof data.detail === 'string' ? ` — ${data.detail}` : '';
          throw new Error(`${data.error ?? 'Error del asistente'}${detail}`);
        }
        setMessages((m) => [...m, { role: 'assistant', text: data.reply || '…' }]);
        if (data.pending_actions?.length) {
          setActions((a) => [
            ...a,
            ...data.pending_actions.map((p: { name: string; args: Record<string, unknown>; summary: string }) => ({
              ...p,
              status: 'pending' as const,
            })),
          ]);
        }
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
    'Crea una cotización para un prospecto',
  ];

  return (
    <div className={`flex flex-col ${compact ? 'h-full' : 'entrophy-panel h-[70dvh] min-h-[30rem]'}`}>
      {/* Header */}
      <div className="relative z-[1] flex items-center gap-3 border-b border-[#a3b545]/15 px-4 py-3">
        <EntrophyOrb />
        <div>
          <p className="font-display text-sm font-bold" style={{ color: ACCENT_LIGHT }}>
            Entrophy
          </p>
          <p className="text-[11px] text-muted">Asistente IA · Gravity Labs</p>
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
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
            <EntrophyOrb size={56} />
            <div>
              <p className="font-display text-lg font-bold text-bone">Hola, soy Entrophy</p>
              <p className="mt-1 max-w-xs text-sm text-muted">
                Puedo consultar licencias, clientes, cotizaciones y cobranza — y ejecutar acciones
                por ti (las críticas te pedirán tu código TOTP).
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
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-indigo-primary/25 text-bone'
                  : 'entrophy-msg-ai text-bone'
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}

        {/* Indicador de pensamiento */}
        {pending && (
          <div className="flex justify-start entrophy-msg-ai-in">
            <div className="entrophy-msg-ai entrophy-thinking flex items-center gap-2.5 rounded-2xl px-4 py-3">
              <EntrophyOrb size={22} thinking />
              <span
                key={thinkIdx}
                className="entrophy-think-text min-w-[8.5rem] text-xs text-muted"
              >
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
            <CriticalCard
              key={`pend-${i}`}
              action={a}
              onConfirm={(code) => confirmAction(i, code)}
            />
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
