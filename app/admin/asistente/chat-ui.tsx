'use client';

import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  RotateCcw,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';

// Componentes de presentación del chat de Entrophy.
// Separados de AsistenteChat.tsx para mantener cada pieza legible:
// acciones por mensaje, bloques de código con copiar, chips de
// seguimiento y el botón "ir al final".

// ---------- Copiar al portapapeles (con fallback legacy) ----------

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fallback para contextos sin clipboard API (http, permisos)
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      ta.remove();
    }
  }
}

export function CopyButton({
  text,
  label = 'Copiar',
  className = '',
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <button
      type="button"
      title={copied ? 'Copiado' : label}
      aria-label={label}
      onClick={async () => {
        await copyText(text);
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      }}
      className={`rounded-lg p-1.5 text-muted transition-colors duration-150 hover:bg-white/10 hover:text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545] ${className}`}
    >
      {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
    </button>
  );
}

// ---------- Bloque de código con botón Copiar (para react-markdown) ----------

export function PreBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Lenguaje opcional declarado por react-markdown en <code class="language-x">.
  // Se lee de las props del hijo (el ref solo se usa en el onClick).
  const codeProps = isValidElement(children)
    ? (children.props as { className?: string })
    : null;
  const lang = codeProps?.className?.match(/language-([\w+-]+)/)?.[1] ?? '';

  return (
    <div className="group/pre relative">
      <pre ref={ref} className="entrophy-pre">
        {children}
      </pre>
      <button
        type="button"
        onClick={async () => {
          const text = ref.current?.textContent ?? '';
          if (!text) return;
          await copyText(text);
          setCopied(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 1500);
        }}
        className="absolute right-2 top-2 flex items-center gap-1 rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[10px] font-medium text-muted opacity-0 backdrop-blur transition-opacity duration-150 hover:text-bone focus-visible:opacity-100 group-hover/pre:opacity-100"
        aria-label="Copiar código"
      >
        {copied ? <Check size={11} className="text-emerald-300" /> : <Copy size={11} />}
        {copied ? 'Copiado' : lang ? `Copiar ${lang}` : 'Copiar'}
      </button>
    </div>
  );
}

// ---------- Barra de acciones por respuesta ----------

export function MessageActions({
  text,
  canRegenerate,
  onRegenerate,
  isError,
  onRetry,
}: {
  text: string;
  canRegenerate?: boolean;
  onRegenerate?: () => void;
  isError?: boolean;
  onRetry?: () => void;
}) {
  // Feedback local (thumbs) — por ahora se guarda solo en estado;
  // si el backend llega a persistirlo, basta con enviar el voto.
  const [vote, setVote] = useState<'up' | 'down' | null>(null);

  return (
    <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 focus-within:opacity-100 group-hover/msg:opacity-100 [@media(hover:none)]:opacity-60">
      <CopyButton text={text} label="Copiar respuesta" />
      {canRegenerate && onRegenerate && (
        <button
          type="button"
          onClick={onRegenerate}
          title="Regenerar respuesta"
          aria-label="Regenerar respuesta"
          className="rounded-lg p-1.5 text-muted transition-colors duration-150 hover:bg-white/10 hover:text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
        >
          <RotateCcw size={13} />
        </button>
      )}
      {isError && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          title="Reintentar"
          className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-amber-300 transition-colors duration-150 hover:bg-amber-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
        >
          <RotateCcw size={12} /> Reintentar
        </button>
      )}
      <button
        type="button"
        onClick={() => setVote((v) => (v === 'up' ? null : 'up'))}
        title="Respuesta útil"
        aria-label="Respuesta útil"
        aria-pressed={vote === 'up'}
        className={`rounded-lg p-1.5 transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545] ${
          vote === 'up' ? 'text-emerald-300' : 'text-muted hover:bg-white/10 hover:text-bone'
        }`}
      >
        <ThumbsUp size={13} />
      </button>
      <button
        type="button"
        onClick={() => setVote((v) => (v === 'down' ? null : 'down'))}
        title="Respuesta poco útil"
        aria-label="Respuesta poco útil"
        aria-pressed={vote === 'down'}
        className={`rounded-lg p-1.5 transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545] ${
          vote === 'down' ? 'text-red-300' : 'text-muted hover:bg-white/10 hover:text-bone'
        }`}
      >
        <ThumbsDown size={13} />
      </button>
    </div>
  );
}

// ---------- Chips de seguimiento contextual ----------

// Sugiere 3 continuaciones según el contenido de la última respuesta.
// Mantiene la conversación fluida sin saturar la pantalla.
function followUpsFor(text: string): string[] {
  const t = text.toLowerCase();
  if (/licencia|venc|renovaci/.test(t)) {
    return ['¿Cuáles vencen pronto?', '¿Hay alguna suspendida?', 'Resume la cartera actual'];
  }
  if (/cotiza|precio|monto|factur|cobranza/.test(t)) {
    return ['¿Cuál es el total?', 'Muéstrame el detalle', '¿Hay cotizaciones por vencer?'];
  }
  if (/error|fall|debug|log|salud|sistema/.test(t)) {
    return ['¿Qué falló recientemente?', '¿Está sano el sistema?', 'Muéstrame los logs de hoy'];
  }
  if (/descarga|app|producto|release/.test(t)) {
    return ['¿Qué apps hay disponibles?', '¿Cuáles tienen más descargas?', 'Comparar opciones'];
  }
  if (/operador|equipo|usuario/.test(t)) {
    return ['¿Quién hizo qué hoy?', '¿Hay cuentas inactivas?', 'Roles y permisos actuales'];
  }
  return ['Dame más detalles', 'Resume en una frase', '¿Cómo puedo actuar con esto?'];
}

export function FollowUpChips({ text, onPick }: { text: string; onPick: (t: string) => void }) {
  const items = followUpsFor(text);
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onPick(s)}
          className="rounded-full border border-[#a3b545]/20 bg-[#a3b545]/5 px-3 py-1 text-[11px] text-muted transition-colors duration-150 hover:border-[#a3b545]/50 hover:bg-[#a3b545]/10 hover:text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
        >
          {s}
        </button>
      ))}
    </div>
  );
}

// ---------- Botón flotante "Ir al final" ----------

export function JumpToBottom({ visible, onClick }: { visible: boolean; onClick: () => void }) {
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Ir al final de la conversación"
      title="Ir al final"
      className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-[#a3b545]/30 bg-[#070b14]/90 text-[#cfe08a] shadow-lg backdrop-blur transition-all duration-150 hover:bg-[#a3b545]/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
    >
      <ArrowDown size={15} />
    </button>
  );
}
