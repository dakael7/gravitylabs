'use client';

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  Columns3,
  Cpu,
  GitMerge,
  Layers,
  Lightbulb,
  MessageSquarePlus,
  Paperclip,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  Pencil,
  Pin,
  Rocket,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Split,
  Square,
  Tag,
  Trash2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  entrophyDeleteChat,
  entrophyGetChat,
  entrophyGetMe,
  entrophyGetPrefs,
  entrophyListChats,
  entrophyRenameChat,
  entrophySavePrefs,
  entrophySetModelChoice,
  entrophySetStrategy,
  type EntrophyChatItem,
  type EntrophyPrefs,
} from './actions';
import { FollowUpChips, JumpToBottom, MessageActions, PreBlock } from './chat-ui';
import { nextThinkingPhrase, thinkingStage } from './thinking';
import {
  dayPartOf,
  pickSuggestions,
  pickWelcome,
  sectionCategory,
  type WelcomeText,
} from './welcome';

// Entrophy · Asistente IA del panel — chat con conversaciones persistentes.
// Acento verde oliva (#a3b545 / #cfe08a sobre el tema oscuro).

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  /** Respuestas alternativas del modo ensayo (2 modelos en paralelo) */
  ensemble?: { model: string; label: string; reply: string }[];
}

interface ModelInfo {
  id: string;
  label: string;
  tier: number;
  cost: number;
}

interface PendingAction {
  name: string;
  args: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'running' | 'done' | 'error';
  result?: string;
}

const PREFS_FALLBACK: EntrophyPrefs = {
  assistant_name: 'Entrophy',
  tone: 'profesional',
  verbosity: 'equilibrada',
  custom_instructions: '',
  feedback_mode: false,
  model_choice: 'auto',
  orchestra_strategy: 'compare',
};
// Las frases del indicador "pensando" viven en ./thinking (pools
// contextuales + barajado + cola de exclusión).
const inputCls =
  'w-full rounded-2xl border border-space-border bg-space-deep px-3.5 py-2.5 text-sm text-bone outline-none focus:border-[#a3b545]';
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
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const pathname = usePathname();
  // Conversación activa persistida entre recargas (localStorage).
  const restoredChatRef = useRef(false);
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  // En la página completa la sidebar estática solo aplica en desktop (md+).
  // En pantallas pequeñas el overlay modal la taparía sobre todo el chat,
  // así que ahí debe iniciar cerrada.
  useEffect(() => {
    if (compact) return;
    setSidebarOpen(window.matchMedia('(min-width: 768px)').matches);
  }, [compact]);
  const [sidebarWidth, setSidebarWidth] = useState(224);
  const [isResizing, setIsResizing] = useState(false);
  const [prefs, setPrefs] = useState<EntrophyPrefs | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [welcomeOut, setWelcomeOut] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [thinkText, setThinkText] = useState('Procesando…');
  // Cola de exclusión: últimos textos mostrados para no repetirlos.
  const recentPhrases = useRef<string[]>([]);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastUserText = useRef<string | null>(null);
  // UX del hilo: scroll pegado al fondo, abort de streaming, chips de
  // contexto/adjuntos (stub), comandos "/" y aviso de límite de texto.
  const stickBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [ctxChips, setCtxChips] = useState<string[]>([]);
  const [attachChips, setAttachChips] = useState<{ name: string; size: number }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [slashOpen, setSlashOpen] = useState(false);
  const [showCtxPresets, setShowCtxPresets] = useState(false);
  // Animación de "escritura" de la respuesta: animFull es el texto
  // completo recibido y animShown cuántos caracteres ya se revelaron.
  // Mientras anima se pinta texto plano (nunca markdown a medias); al
  // terminar se renderiza el Markdown limpio de golpe.
  const [animFull, setAnimFull] = useState<string | null>(null);
  const [animShown, setAnimShown] = useState(0);
  const animRaf = useRef(0);

  // Revelado progresivo del texto de Entrophy (~4s máx. para textos
  // largos, mucho más rápido en respuestas cortas). El auto-scroll solo
  // actúa si el usuario sigue pegado al fondo (stickBottom).
  const startReveal = useCallback((full: string) => {
    cancelAnimationFrame(animRaf.current);
    setAnimFull(full);
    setAnimShown(0);
  }, []);

  // Completa la animación al instante (clic en el texto o Detener).
  const finishReveal = useCallback(() => {
    cancelAnimationFrame(animRaf.current);
    setAnimFull(null);
  }, []);

  const refreshChats = useCallback(() => {
    entrophyListChats().then((r) => {
      setChatsReady(true);
      if (r.ok) {
        setChats(r.data);
        setChatsError(null);
      } else {
        console.error('[Entrophy] entrophyListChats falló:', r.error);
        setChatsError(r.error);
      }
    });
  }, []);

  const openChat = useCallback((id: string) => {
    setLoadingChat(true);
    setActions([]);
    finishReveal();
    entrophyGetChat(id).then((r) => {
      if (r.ok) {
        setChatId(id);
        setMessages(r.data.messages);
      } else {
        setMessages([{ role: 'assistant', text: `⚠️ No se pudo abrir la conversación: ${r.error}` }]);
      }
      setLoadingChat(false);
      if (compact || (typeof window !== 'undefined' && window.innerWidth < 768)) {
        setSidebarOpen(false);
      }
    });
  }, [compact, finishReveal]);

  // Carga inicial: conversaciones + preferencias + restauración del
  // chat activo persistido (una sola vez, cuando la lista ya llegó).
  useEffect(() => {
    const t = setTimeout(() => {
      refreshChats();
      entrophyGetPrefs().then((r) => {
        if (r.ok) setPrefs(r.data);
      });
      fetch('/api/asistente/models')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.models) setModels(d.models as ModelInfo[]);
        })
        .catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [refreshChats]);

  // Restaura la conversación activa guardada en localStorage si
  // sigue existiendo en la lista recién cargada (una sola vez por
  // montaje; newChat limpia la clave explícitamente).
  useEffect(() => {
    if (!chatsReady || restoredChatRef.current) return;
    restoredChatRef.current = true;
    try {
      const saved = localStorage.getItem(ACTIVE_CHAT_KEY);
      if (saved && chats.some((c) => c.id === saved)) openChat(saved);
    } catch {
      /* almacenamiento no disponible */
    }
  }, [chatsReady, chats, openChat]);

  // Persiste el id activo cada vez que cambia (solo escribe, nunca
  // borra: el borrado lo hace newChat de forma explícita para no
  // perder la clave antes de que termine la restauración).
  useEffect(() => {
    if (!chatId) return;
    try {
      localStorage.setItem(ACTIVE_CHAT_KEY, chatId);
    } catch {
      /* almacenamiento no disponible */
    }
  }, [chatId]);

  // Bienvenida personalizada: se resuelve UNA sola vez por montaje
  // (welcomeDone) para que ningún efecto posterior pise el saludo ya
  // elegido; sessionStorage evita repetir la última combinación.
  // Mientras tanto el bloque muestra un skeleton limpio (sin flash del
  // texto por defecto). pathname se lee vía ref: la sección que
  // contextualiza las sugerencias es la del momento de apertura.
  const welcomeDone = useRef(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  useEffect(() => {
    if (welcomeDone.current) return;
    welcomeDone.current = true;
    let alive = true;
    entrophyGetMe().then((r) => {
      if (!alive) return;
      const me = r.ok ? r.data : { name: '', roleLabel: '' };
      const dp = dayPartOf(new Date().getHours());
      try {
        const lastIdx = Number(sessionStorage.getItem(WELCOME_KEY) ?? -1);
        const w = pickWelcome(me.name, me.roleLabel, dp, lastIdx);
        sessionStorage.setItem(WELCOME_KEY, String(w.index));
        setWelcome(w.text);
        const lastSug = JSON.parse(sessionStorage.getItem(SUGGEST_KEY) ?? '[]') as string[];
        const picks = pickSuggestions(sectionCategory(pathnameRef.current), new Set(lastSug));
        sessionStorage.setItem(SUGGEST_KEY, JSON.stringify(picks));
        setSuggestions(picks);
      } catch {
        setWelcome(pickWelcome(me.name, me.roleLabel, dp, -1).text);
        setSuggestions(pickSuggestions(sectionCategory(pathnameRef.current), new Set()));
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // Rota las frases del indicador mientras Entrophy "piensa":
  // setTimeout encadenado con intervalo aleatorio (1.5–3.2s), primera
  // frase = etapa contextual si el tema es reconocible, y exclusión de
  // las últimas 6 para que nunca se repita seguidamente.
  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const userText = lastUserText.current ?? '';
    const tone = prefs?.tone;

    const pushRecent = (phrase: string) => {
      recentPhrases.current = [...recentPhrases.current, phrase].slice(-6);
    };

    // Etapa inicial contextual (p. ej. "Consultando licencias…"):
    // imita la fase real de consulta antes de alternar con el pool.
    const stage = thinkingStage(userText);
    if (stage) {
      setThinkText(stage);
      pushRecent(stage);
    }

    const loop = () => {
      if (cancelled) return;
      const phrase = nextThinkingPhrase(userText, recentPhrases.current, tone);
      pushRecent(phrase);
      setThinkText(phrase);
      timer = setTimeout(loop, 1500 + Math.random() * 1700);
    };
    // Sin etapa contextual la primera rotación es casi inmediata.
    timer = setTimeout(loop, stage ? 1600 + Math.random() * 900 : 350 + Math.random() * 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // lastUserText y recentPhrases son refs (siempre frescos); prefs?.tone
    // solo re-dispara el ciclo si cambia el tono a mitad de "pensando".
  }, [pending, prefs?.tone]);

  useEffect(() => {
    // Auto-scroll solo si el usuario está pegado al fondo; si subió a
    // leer, no lo arrastramos (el botón "Ir al final" aparece).
    if (stickBottom.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, actions.length, pending]);

  const onMessagesScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    stickBottom.current = nearBottom;
    setShowJump(!nearBottom && el.scrollHeight > el.clientHeight + 80);
  };

  const jumpToBottom = () => {
    stickBottom.current = true;
    setShowJump(false);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const stopGeneration = () => {
    finishReveal();
    abortRef.current?.abort();
  };

  useEffect(() => {
    if (!animFull) return;
    // Motor de revelado por deltaMs real (no intervalo fijo): cada frame
    // gasta un presupuesto de "caracteres" proporcional al tiempo real
    // transcurrido, así la velocidad se mantiene aunque el frame caiga.
    // La velocidad base se adapta a la longitud (~2.5s para textos
    // largos, respuestas cortas casi instantáneas).
    const rate = Math.min(2600, Math.max(1000, animFull.length / 2.5));
    // Signos que cuestan más presupuesto → micro-pausas naturales de
    // "escritura" al final de frases, listas y saltos de línea.
    const PAUSE = new Set(['\n', '.', ',', ';', ':', '!', '?', '—', ')']);
    let pos = 0;
    let last = performance.now();
    let lastScroll = 0;
    const tick = (now: number) => {
      const dt = Math.min(now - last, 64); // cap: pestañas en 2º plano no "vuelan"
      last = now;
      let budget = (dt / 1000) * rate;
      // Avanza hasta agotar el presupuesto; cada char cuesta 1 y la
      // puntuación ~9. Un solo setState por frame = lote temporal.
      while (pos < animFull.length && budget > 0) {
        const cost = PAUSE.has(animFull[pos]) ? 9 : 1;
        if (budget < cost && pos > 0) break;
        budget -= cost;
        pos++;
      }
      setAnimShown(pos);
      // Scroll instantáneo y throttled (~80ms): solo si el usuario sigue
      // pegado al fondo; si subió a leer, su posición no se toca.
      if (stickBottom.current && now - lastScroll > 80) {
        lastScroll = now;
        bottomRef.current?.scrollIntoView();
      }
      if (pos < animFull.length) {
        animRaf.current = requestAnimationFrame(tick);
      } else {
        // Un frame extra para pintar el texto completo antes del swap a Markdown
        animRaf.current = requestAnimationFrame(() => setAnimFull(null));
      }
    };
    animRaf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRaf.current);
  }, [animFull]);

  // La bienvenida termina de desvanecer una vez que hay mensajes
  useEffect(() => {
    if (!welcomeOut || messages.length === 0) return;
    const t = setTimeout(() => setWelcomeOut(false), 420);
    return () => clearTimeout(t);
  }, [welcomeOut, messages.length]);

  function newChat() {
    setChatId(null);
    setMessages([]);
    setActions([]);
    setInput('');
    finishReveal();
    // "Nueva conversación" desactiva la persistencia del chat activo.
    try {
      localStorage.removeItem(ACTIVE_CHAT_KEY);
    } catch {
      /* almacenamiento no disponible */
    }
    if (taRef.current) taRef.current.style.height = 'auto';
    if (compact || (typeof window !== 'undefined' && window.innerWidth < 768)) {
      setSidebarOpen(false);
    }
  }

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    setIsResizing(true);
    const onMove = (ev: PointerEvent) =>
      setSidebarWidth(Math.min(480, Math.max(200, startW + ev.clientX - startX)));
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function toggleFeedback() {
    if (!prefs) return;
    const next = { ...prefs, feedback_mode: !prefs.feedback_mode };
    setPrefs(next);
    void entrophySavePrefs({ feedback_mode: next.feedback_mode });
  }

  const modelChoice = prefs?.model_choice ?? 'auto';
  const orchestrated = modelChoice === 'ensemble' || modelChoice === 'orchestra';
  const strategy = prefs?.orchestra_strategy ?? 'compare';

  function changeModel(choice: string) {
    if (choice === modelChoice) return;
    setPrefs((p) => ({ ...(p ?? PREFS_FALLBACK), model_choice: choice }));
    void entrophySetModelChoice(choice);
  }

  function changeStrategy(s: string) {
    if (s === strategy) return;
    setPrefs((p) => ({ ...(p ?? PREFS_FALLBACK), orchestra_strategy: s }));
    void entrophySetStrategy(s);
  }

  function send(text?: string, opts?: { regenerate?: boolean }) {
    const msg = (text ?? input).trim();
    if (!msg || pending) return;
    const regenerate = opts?.regenerate === true;
    const wasEmpty = !regenerate && messages.length === 0 && !loadingChat;
    if (wasEmpty) {
      setWelcomeOut(true);
    }
    const startedAt = Date.now();
    // Texto "visible" vs "enviado": los chips de contexto y los nombres
    // de adjuntos viajan como sufijo estructurado solo en el payload,
    // sin ensuciar la burbuja del usuario.
    const ctxSuffix =
      ctxChips.length > 0 ? `\n\n[Contexto activo: ${ctxChips.join(', ')}]` : '';
    const attachSuffix =
      attachChips.length > 0
        ? `\n\n[Archivos adjuntos: ${attachChips.map((a) => a.name).join(', ')}]`
        : '';
    // En regeneración `msg` ya es el último texto enviado (con sufijos);
    // no se vuelve a anexar contexto para no duplicarlo.
    const wireMsg = regenerate ? msg : msg + ctxSuffix + attachSuffix;
    if (!regenerate) {
      stickBottom.current = true;
      setShowJump(false);
      setInput('');
      setSlashOpen(false);
      setAttachChips([]);
      if (taRef.current) taRef.current.style.height = 'auto';
      lastUserText.current = wireMsg;
      setMessages((m) => [...m, { role: 'user' as const, text: msg }]);
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    // Cualquier animación en curso pasa a texto completo de inmediato:
    // el nuevo turno reemplaza al anterior como "último mensaje".
    finishReveal();

    startTransition(async () => {
      try {
        const res = await fetch('/api/asistente', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId ?? undefined,
            text: wireMsg,
            ...(regenerate ? { regenerate: true } : {}),
            ...(modelChoice === 'orchestra'
              ? { mode: 'orchestra' }
              : modelChoice === 'ensemble'
                ? { mode: 'ensemble' }
                : modelChoice !== 'auto'
                  ? { model: modelChoice }
                  : {}),
            ...(orchestrated ? { strategy } : {}),
          }),
          signal: ctrl.signal,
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
        // Animación de escritura sobre el buffer completo (el backend
        // entrega el texto entero; no hay SSE que sincronizar).
        if (data.reply) startReveal(data.reply);
        setMessages((m) => {
          const replyMsg = {
            role: 'assistant' as const,
            text: data.reply || '…',
            ...(Array.isArray(data.ensemble) && data.ensemble.length > 1
              ? { ensemble: data.ensemble as ChatMsg['ensemble'] }
              : {}),
          };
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
        if (err instanceof DOMException && err.name === 'AbortError') {
          setMessages((m) => [
            ...m,
            { role: 'assistant', text: '⏹ Generación detenida.' },
          ]);
          return;
        }
        setMessages((m) => [
          ...m,
          { role: 'assistant', text: `⚠️ ${err instanceof Error ? err.message : 'Error al contactar a Entrophy'}` },
        ]);
      } finally {
        abortRef.current = null;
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

  // Bienvenida personalizada: nombre/rol del operador + franja horaria,
  // y 4 sugerencias contextuales según la sección del panel donde se
  // abrió el chat. Se calculan una vez al montar (sessionStorage evita
  // repetir la última combinación de saludo y sugerencias).
  const [welcome, setWelcome] = useState<WelcomeText | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const remixSuggestions = useCallback(() => {
    try {
      const last = JSON.parse(sessionStorage.getItem(SUGGEST_KEY) ?? '[]') as string[];
      // Excluye las ya vistas en la sesión Y las visibles ahora, para
      // que "Mezclar" realmente cambie el set.
      const picks = pickSuggestions(sectionCategory(pathname), new Set([...last, ...suggestions]));
      sessionStorage.setItem(SUGGEST_KEY, JSON.stringify(picks));
      setSuggestions(picks);
    } catch {
      /* sessionStorage no disponible */
    }
  }, [pathname, suggestions]);

  const showEmpty = !loadingChat && messages.length === 0;
  // Evita duplicados visuales: dos turnos de usuario consecutivos con
  // texto identico (reintentos o estados repetidos) se muestran una vez.
  const renderMessages = messages.filter(
    (m, i) =>
      !(
        m.role === 'user' &&
        i > 0 &&
        messages[i - 1].role === 'user' &&
        messages[i - 1].text === m.text
      ),
  );
  const taRef = useRef<HTMLTextAreaElement>(null);
  const autoGrow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto';
    // Cap 120px = max-h-[120px] del textarea: a partir de ahí el
    // overflow-y-auto muestra scroll interno en vez de seguir creciendo.
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  // ---------- Composer: chips de contexto, adjuntos y comandos "/" ----------
  const MAX_INPUT = 4000;
  const CONTEXT_PRESETS = ['Panel admin', 'Catálogo de descargas', 'Rango: hoy', 'Solo lectura'];

  // Catálogo tipado de comandos "/": añadir uno nuevo es solo
  // agregar una entrada aquí (cmd, descripción, categoría y, si
  // aplica, argumento libre + constructor de prompt estructurado).
  type SlashCategory = 'Datos' | 'Control' | 'Hilo';
  interface SlashCommand {
    cmd: string;
    desc: string;
    cat: SlashCategory;
    /** true si admite argumento libre tras un espacio (ej. /catalogo prices) */
    takesArg?: boolean;
    /** Prompt estructurado que se envía al pulsar Enter con argumento */
    build?: (arg: string) => string;
  }
  const SLASH_COMMANDS: SlashCommand[] = [
    { cmd: '/resumen', desc: 'Resumen ejecutivo del panel y alertas clave', cat: 'Datos' },
    { cmd: '/licencias', desc: 'Licencias por vencer o clientes en riesgo', cat: 'Datos' },
    { cmd: '/cobranza', desc: 'Cartera pendiente y vencimientos', cat: 'Datos' },
    {
      cmd: '/catalogo',
      desc: 'Apps, builds y rutas descargables',
      cat: 'Datos',
      takesArg: true,
      build: (a) =>
        `Catálogo de descargas — filtra por "${a}": builds pendientes, rutas de descarga y apps publicadas.`,
    },
    { cmd: '/logs', desc: 'Errores recientes y diagnósticos', cat: 'Datos' },
    { cmd: '/contexto', desc: 'Mostrar u ocultar chips de contexto', cat: 'Control' },
    { cmd: '/modo', desc: 'Cambiar el modo de respuesta (concisa/equilibrada/detallada)', cat: 'Control' },
    { cmd: '/nuevo', desc: 'Iniciar una conversación nueva', cat: 'Hilo' },
    { cmd: '/limpiar', desc: 'Vaciar el texto del composer', cat: 'Hilo' },
  ];

  // Estado del menú "/" derivado del input en cada render:
  // - slashQuery: texto tras la "/" inicial.
  // - slashCmdTok: nombre del comando (token anterior al primer espacio).
  // - slashArg: argumento libre ya tecleado tras el espacio.
  const slashQuery = input.startsWith('/') ? input.slice(1) : null;
  const slashSpace = slashQuery?.indexOf(' ') ?? -1;
  const slashCmdTok =
    slashQuery !== null
      ? (slashSpace === -1 ? slashQuery : slashQuery.slice(0, slashSpace)).toLowerCase()
      : '';
  const slashArg =
    slashQuery !== null && slashSpace !== -1 ? slashQuery.slice(slashSpace + 1).trim() : '';
  const slashBase = SLASH_COMMANDS.find((c) => c.cmd.slice(1) === slashCmdTok);
  // El menú solo existe mientras se escribe el NOMBRE del comando
  // (sin espacio final ni argumento); con argumento se compone el
  // prompt directamente y Enter lo envía estructurado.
  const slashTypingName =
    slashQuery !== null && slashArg === '' && !/\s$/.test(slashQuery);
  const slashMatches = slashTypingName
    ? SLASH_COMMANDS.filter((c) => {
        const q = slashCmdTok;
        return (
          c.cmd.slice(1).startsWith(q) ||
          c.desc.toLowerCase().includes(q) ||
          c.cat.toLowerCase().includes(q)
        );
      })
    : [];
  const slashVisible = slashOpen && slashMatches.length > 0;
  // Índice resaltado para navegación con flechas (se reinicia al
  // cambiar el set de coincidencias).
  const [slashIdx, setSlashIdx] = useState(0);
  useEffect(() => {
    queueMicrotask(() => setSlashIdx(0));
  }, [slashCmdTok, slashVisible]);
  // Modo argumento: comando válido con takesArg y texto tras el espacio.
  const slashArgMode = slashArg !== '' && slashBase?.takesArg === true;
  const slashIdxSafe = Math.min(slashIdx, Math.max(slashMatches.length - 1, 0));

  const runSlash = (name: string) => {
    const def = SLASH_COMMANDS.find((c) => c.cmd === name);
    setSlashOpen(false);
    setSlashIdx(0);
    if (taRef.current) taRef.current.style.height = 'auto';
    if (def?.takesArg) {
      // Comandos de consulta: deja "/cmd " en el input para que el
      // usuario escriba el argumento; Enter envía el prompt armado.
      setInput(`${name} `);
      return;
    }
    setInput('');
    if (name === '/nuevo') newChat();
    else if (name === '/limpiar') {
      /* input ya quedó vacío arriba */
    } else if (name === '/contexto') {
      // Alterna la fila de presets de contexto
      setShowCtxPresets((s) => !s);
    } else if (name === '/modo') {
      // Rota el modo de respuesta (verbosity) y persiste la preferencia.
      const order: EntrophyPrefs['verbosity'][] = ['concisa', 'equilibrada', 'detallada'];
      const cur = prefs?.verbosity ?? 'equilibrada';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      setPrefs((p) => (p ? { ...p, verbosity: next } : p));
      entrophySavePrefs({ verbosity: next });
    }
  };

  // El composer alinea todo por el centro mientras el textarea ocupe
  // una sola línea; al crecer a varias (Shift+Enter) pasa a items-end
  // para que los botones acompañen al borde inferior del texto.
  const isMultiline = input.includes('\n');

  const composerForm = (
    <div className="w-full">
      {/* Chips activos: contexto y adjuntos (viajan como sufijo en el
          payload, sin ensuciar la burbuja visible) */}
      {(ctxChips.length > 0 || attachChips.length > 0 || showCtxPresets) && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {ctxChips.map((c) => (
            <span
              key={c}
              className="flex items-center gap-1 rounded-full border border-[#a3b545]/30 bg-[#a3b545]/10 px-2.5 py-1 text-[10px] font-medium text-[#dce99d]"
            >
              <Tag size={10} /> {c}
              <button
                type="button"
                onClick={() => setCtxChips((cs) => cs.filter((x) => x !== c))}
                aria-label={`Quitar contexto ${c}`}
                className="rounded-full p-0.5 hover:bg-white/10"
              >
                <X size={10} />
              </button>
            </span>
          ))}
          {attachChips.map((a, i) => (
            <span
              key={`${a.name}-${i}`}
              className="flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-400/10 px-2.5 py-1 text-[10px] font-medium text-sky-200"
            >
              <Paperclip size={10} /> {a.name}
              <button
                type="button"
                onClick={() => setAttachChips((as) => as.filter((_, j) => j !== i))}
                aria-label={`Quitar adjunto ${a.name}`}
                className="rounded-full p-0.5 hover:bg-white/10"
              >
                <X size={10} />
              </button>
            </span>
          ))}
          {showCtxPresets &&
            CONTEXT_PRESETS.filter((p) => !ctxChips.includes(p)).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setCtxChips((cs) => [...cs, p]);
                  setShowCtxPresets(false);
                }}
                className="rounded-full border border-dashed border-[#a3b545]/40 px-2.5 py-1 text-[10px] text-muted transition-colors hover:border-[#a3b545]/70 hover:text-bone"
              >
                + {p}
              </button>
            ))}
        </div>
      )}

      {/* Menú de comandos "/": filtro en vivo, navegación con
          flechas y micro-badge de categoría a la derecha. */}
      {slashVisible && (
        <div className="entrophy-composer mb-2 overflow-hidden rounded-2xl border border-[#a3b545]/25 bg-[#070b14]/95 shadow-xl backdrop-blur">
          {slashMatches.map((c, i) => {
            const selected = i === slashIdxSafe;
            // Resalta la coincidencia dentro del nombre del comando.
            const qi = c.cmd.toLowerCase().indexOf('/' + slashCmdTok);
            const hit =
              slashCmdTok && qi >= 0 ? c.cmd.slice(qi, qi + slashCmdTok.length + 1) : '';
            const [pre, post] = hit
              ? [c.cmd.slice(0, qi), c.cmd.slice(qi + hit.length)]
              : [c.cmd, ''];
            return (
              <button
                key={c.cmd}
                type="button"
                onMouseEnter={() => setSlashIdx(i)}
                onClick={() => runSlash(c.cmd)}
                className={`flex w-full items-center gap-3 px-3.5 py-2 text-left transition-colors ${
                  selected ? 'bg-[#a3b545]/12' : 'hover:bg-[#a3b545]/10'
                }`}
              >
                <span className="font-mono text-xs font-semibold text-[#cfe08a]">
                  {pre}
                  {hit && <span className="text-bone">{hit}</span>}
                  {post}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{c.desc}</span>
                {c.takesArg && (
                  <span className="shrink-0 font-mono text-[9px] text-muted/60">[arg]</span>
                )}
                <span className="shrink-0 rounded border border-[#a3b545]/25 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted">
                  {c.cat}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Eje vertical único: items-center en 1 línea (min-h 56px),
          items-end solo cuando el textarea crece a varias líneas.
          group/field permite mostrar el badge "/ comandos" al foco. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={
          showEmpty
            ? `entrophy-composer entrophy-composer-pill group/field relative z-10 flex min-h-[56px] w-full ${isMultiline ? 'items-end' : 'items-center'} gap-3 rounded-full border border-[#a3b545]/25 bg-black/40 px-3.5 py-2 backdrop-blur-md`
            : `entrophy-composer entrophy-composer-pill group/field relative z-[1] mx-3 mb-3 mt-auto flex min-h-[56px] w-[calc(100%-1.5rem)] ${isMultiline ? 'items-end' : 'items-center'} gap-3 self-center rounded-full border border-[#a3b545]/15 bg-black/40 px-3.5 py-2 backdrop-blur-md`
        }
      >
        {/* Adjuntar (stub): el backend aún no procesa binarios; el nombre
            viaja como nota en el payload para que Entrophy lo sepa. */}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          title="Adjuntar archivo (el contenido se referencia por nombre)"
          aria-label="Adjuntar archivo"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-xl p-0 text-muted leading-none transition-colors hover:bg-white/10 hover:text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
        >
          <Paperclip size={15} />
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) {
              setAttachChips((as) => [
                ...as,
                ...files.map((f) => ({ name: f.name, size: f.size })),
              ]);
            }
            e.target.value = '';
          }}
        />
        {/* Chips de contexto rápidos */}
        <button
          type="button"
          onClick={() => setShowCtxPresets((s) => !s)}
          title="Chips de contexto"
          aria-label="Alternar chips de contexto"
          aria-pressed={showCtxPresets}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-xl p-0 leading-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545] ${
            ctxChips.length > 0 || showCtxPresets
              ? 'bg-[#a3b545]/15 text-[#cfe08a]'
              : 'text-muted hover:bg-white/10 hover:text-bone'
          }`}
        >
          <Tag size={16} />
        </button>
        <div className="relative min-w-0 flex-1">
          {/* Eje vertical estricto: el textarea es una caja de
              22px (text-[15px]/leading-[22px]) sin padding ni margin
              heredados — p-0 m-0 evita que el placeholder suba.
              autoGrow (scrollHeight, cap 120px) solo lo hace crecer
              con saltos de línea; overflow-y-auto permite scroll
              interno solo cuando supera max-h. */}
          <textarea
            ref={taRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSlashOpen(e.target.value.startsWith('/'));
              autoGrow(e.target);
            }}
            onKeyDown={(e) => {
              // Argumento de comando de consulta (ej. "/catalogo prices"):
              // Enter envía el prompt estructurado construido por build().
              if (slashArgMode && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const arg = slashArg;
                const def = slashBase;
                setInput('');
                setSlashOpen(false);
                if (taRef.current) taRef.current.style.height = 'auto';
                send(def?.build ? def.build(arg) : arg);
                return;
              }
              if (slashVisible) {
                // Navegación del menú: flechas ciclan, Enter/Tab eligen,
                // Escape cierra sin enviar.
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashIdx((i) => (i + 1) % slashMatches.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  runSlash(slashMatches[slashIdxSafe].cmd);
                  return;
                }
                if (e.key === 'Escape') {
                  setSlashOpen(false);
                  return;
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="Pregúntale a Entrophy…"
            rows={1}
            maxLength={8000}
            className="block h-[22px] max-h-[120px] w-full flex-1 resize-none overflow-y-auto border-0 bg-transparent p-0 m-0 self-center text-[15px] leading-[22px] text-bone outline-none placeholder:leading-[22px]"
          />
          {/* Contador sutil al acercarse al límite */}
          {input.length > MAX_INPUT * 0.8 && (
            <span
              className={`pointer-events-none absolute -top-4 right-1 text-[10px] ${
                input.length >= MAX_INPUT ? 'text-red-300' : 'text-muted'
              }`}
            >
              {input.length.toLocaleString()}/{MAX_INPUT.toLocaleString()}
            </span>
          )}
        </div>
        {/* Badge del atajo "/" como ítem flex centrado: solo visible
            cuando el composer tiene el foco (group/field en el form). */}
        <span className="pointer-events-none shrink-0 self-center rounded border border-white/10 bg-white/5 px-2.5 py-1.5 font-mono text-[9px] leading-none text-muted/70 opacity-0 transition-opacity duration-150 group-focus-within/field:opacity-100">
          / comandos
        </span>
        {pending ? (
          <button
            type="button"
            onClick={stopGeneration}
            aria-label="Detener generación"
            title="Detener"
            className="entrophy-send entrophy-send-stop inline-flex w-10 shrink-0 items-center justify-center self-center p-0 leading-none"
          >
            <Square size={14} className="fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Enviar mensaje"
            className="entrophy-send inline-flex w-10 shrink-0 items-center justify-center self-center p-0 leading-none"
          >
            <Send size={17} />
          </button>
        )}
      </form>
    </div>
  );
  const composer = showEmpty ? (
    <div className="entrophy-rise relative z-10 mt-6 w-full" style={{ animationDelay: '0.32s' }}>
      <span className="entrophy-composer-halo" aria-hidden />
      {composerForm}
    </div>
  ) : (
    composerForm
  );

  const sidebar = (
    <ConversationsSidebar
      chats={chats}
      chatsReady={chatsReady}
      chatsError={chatsError}
      onRetry={refreshChats}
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
      onClose={compact ? () => setSidebarOpen(false) : () => setSidebarOpen(false)}
    />
  );

  return (
    <div
      className={`relative flex h-full min-h-0 overflow-hidden ${
        compact ? '' : 'entrophy-panel entrophy-bleed'
      }`}
    >
      {/* Burbujitas tenues flotando hacia arriba */}
      <span className="entrophy-bubbles" aria-hidden>
        <i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
      </span>
      {/* Sidebar estático: redimensionable con el mouse (página, desktop) */}
      {!compact && (
        <div
          className={`relative hidden shrink-0 overflow-hidden md:flex ${
            isResizing ? '' : 'transition-[width] duration-300 ease-in-out'
          }`}
          style={{ width: sidebarOpen ? sidebarWidth : 0 }}
        >
          <div className="relative h-full shrink-0" style={{ width: sidebarWidth }}>
            {sidebar}
            {sidebarOpen && (
              <div className="entrophy-resize-handle" onPointerDown={startResize} />
            )}
          </div>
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
          className={`fixed inset-0 z-50 flex transition-opacity duration-300 md:hidden ${
            sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            className={`entrophy-drawer-mobile flex h-full w-[82vw] max-w-[320px] flex-col border-r border-[#a3b545]/25 shadow-[20px_0_60px_rgba(0,0,0,0.75)] transition-transform duration-300 ease-out ${
              sidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {sidebar}
          </div>
          <button
            type="button"
            aria-label="Cerrar conversaciones"
            onClick={() => setSidebarOpen(false)}
            className={`flex-1 bg-black/70 backdrop-blur-sm transition-opacity duration-300 ${
              sidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
      )}

      {/* Chat */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header — z sobre el hilo de mensajes para que los dropdowns sean clickeables */}
        <div className="relative z-[6] flex items-center gap-2 border-b border-[#a3b545]/15 bg-[#070b14]/65 px-3 py-2.5 backdrop-blur-xl sm:gap-3 sm:px-4 sm:py-3">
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
            {/* Header editorial: nombre del asistente + micro-badge de
                estado (en línea/conectando/sin conexión) y título del
                chat truncado en una sola línea. */}
            <p className="truncate font-display text-sm font-bold text-bone">
              {prefs?.assistant_name ?? 'Entrophy'}
            </p>
            <p className="flex items-center gap-1.5 truncate text-[11px] text-muted">
              <span
                className={`shrink-0 rounded-full border px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider ${
                  chatsError
                    ? 'border-red-400/40 text-red-300'
                    : chatsReady
                      ? 'border-emerald-400/40 text-emerald-300'
                      : 'border-amber-300/40 text-amber-300'
                }`}
              >
                {chatsError ? 'sin conexión' : chatsReady ? 'en línea' : 'conectando…'}
              </span>
              <span className="truncate">
                {loadingChat
                  ? 'Abriendo…'
                  : chats.find((c) => c.id === chatId)?.title ?? 'Nueva conversación'}
              </span>
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {pending && (
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <i className="entrophy-dot" style={{ width: 5, height: 5 }} />
                procesando…
              </span>
            )}
            {models.length > 0 && (
              <ModelPicker value={modelChoice} models={models} onChange={changeModel} />
            )}
            {orchestrated && (
              <StrategyPicker value={strategy} onChange={changeStrategy} />
            )}
            {prefs && (
              <button
                type="button"
                onClick={toggleFeedback}
                title={prefs.feedback_mode ? 'Modo feedback activo — clic para desactivar' : 'Activar modo feedback'}
                className={`rounded-lg p-1.5 transition-colors ${
                  prefs.feedback_mode
                    ? 'bg-[#a3b545]/20 text-[#cfe08a]'
                    : 'text-muted hover:bg-white/5 hover:text-bone'
                }`}
              >
                <Lightbulb size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setPrefsOpen(true)}
              title="Personalizar a Entrophy"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
            >
              <Settings size={16} />
            </button>
            {headerExtra}
          </div>
        </div>

        {/* Mensajes — key por conversación para la transición de entrada.
            El hilo se centra con max-w-3xl (ancho de lectura óptimo,
            estilo Claude/ChatGPT) dentro del área con scroll completa. */}
        <div
          key={chatId ?? 'new'}
          onScroll={onMessagesScroll}
          className="entrophy-messages entrophy-view-in relative flex-1 overflow-y-auto overflow-x-hidden p-4"
        >
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          {loadingChat && (
            <div className="space-y-3 py-2">
              <div className="entrophy-shimmer h-10 w-2/3" />
              <div className="entrophy-shimmer ml-auto h-10 w-1/2" />
              <div className="entrophy-shimmer h-14 w-3/5" />
            </div>
          )}
          {(!loadingChat && messages.length === 0) || welcomeOut ? (
            <div
              className={`entrophy-welcome absolute inset-0 overflow-hidden ${
                welcomeOut && messages.length > 0 ? 'entrophy-welcome-out' : ''
              }`}
            >
              <span className="entrophy-aurora" aria-hidden />
              <div className="flex min-h-full flex-col items-center justify-center gap-4 p-4 text-center">
              {/* Nebulosas verdes de fondo */}
              <span
                className="entrophy-nebula entrophy-nebula-g1"
                style={{ width: 360, height: 360, top: '-12%', left: '-14%' }}
              />
              <span
                className="entrophy-nebula entrophy-nebula-g2"
                style={{ width: 320, height: 320, bottom: '-16%', right: '-10%' }}
              />
              <span
                className="entrophy-nebula entrophy-nebula-g3"
                style={{ width: 240, height: 240, top: '34%', right: '22%' }}
              />
              <div className="relative z-10 mx-auto flex w-full max-w-xl flex-col items-center gap-4">
                <div className="entrophy-rise">
                  <EntrophyOrb size={64} />
                </div>
                {/* Mientras se resuelve la bienvenida (operador +
                    franja horaria) se muestra un skeleton limpio —
                    nunca el texto por defecto que luego "parpadea". */}
                {!welcome ? (
                  <div className="flex w-full flex-col items-center gap-4">
                    <div className="entrophy-shimmer h-8 w-64 rounded-lg" />
                    <div className="entrophy-shimmer h-4 w-52 rounded-lg" />
                    <div className="flex gap-2">
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="entrophy-shimmer h-8 w-28 rounded-full" />
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                {/* Saludo personalizado (nombre + franja horaria) con
                    micro-entrada de 180ms; ya resuelto, sin flash. */}
                <div className="entrophy-welcome-in text-center">
                  <p className="font-display text-2xl font-bold text-bone">
                    {welcome.title}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {welcome.subtitle}
                  </p>
                </div>
                <div className="entrophy-welcome-in flex flex-wrap items-center justify-center gap-2" style={{ animationDelay: '80ms' }}>
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-full border border-[#a3b545]/30 bg-[#a3b545]/5 px-3.5 py-1.5 text-xs text-muted transition-all hover:border-[#a3b545]/60 hover:bg-[#a3b545]/10 hover:text-bone"
                    >
                      {s}
                    </button>
                  ))}
                  {/* Remix discreto: vuelve a barajar las sugerencias
                      sin romper la limpieza visual del bloque */}
                  <button
                    type="button"
                    onClick={remixSuggestions}
                    title="Mezclar sugerencias"
                    aria-label="Mezclar sugerencias"
                    className="rounded-full p-1.5 text-muted/60 transition-colors hover:bg-white/5 hover:text-bone focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
                  >
                    <Shuffle size={13} />
                  </button>
                </div>
                  </>
                )}
                {composer}
              </div>
              </div>
            </div>
          ) : null}
          {renderMessages.map((m, i) => {
            const isLast = i === renderMessages.length - 1;
            const isError =
              m.role === 'assistant' &&
              (m.text.startsWith('⚠️') || m.text.startsWith('❌') || m.text.startsWith('⏹'));
            // ¿Este mensaje está en plena animación de escritura? Solo el
            // último asistente puede estar revelándose; el resto muestra
            // su Markdown final.
            const typing =
              isLast &&
              m.role === 'assistant' &&
              animFull !== null &&
              animShown < animFull.length &&
              m.text === animFull;
            // El texto revelado se parte en trozos fijos (~18 chars):
            // cada trozo monta una vez con animación fade+blur, lo que
            // da "micro-vida" al borde sin re-animar todo el mensaje.
            const typingChunks: string[] = [];
            if (typing) {
              const shown = animFull.slice(0, animShown);
              for (let k = 0; k < shown.length; k += 18) {
                typingChunks.push(shown.slice(k, k + 18));
              }
            }
            return (
            <div key={i} className="group/msg space-y-2">
              <div
                className={`flex ${m.role === 'user' ? 'justify-end entrophy-msg-user' : 'justify-start entrophy-msg-ai-in'}`}
              >
                <div
                  className={`text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-indigo-primary/20 px-4 py-2.5 text-bone'
                      : 'entrophy-msg-ai w-full rounded-2xl px-4 py-3 text-bone transition-[box-shadow,border-color] duration-200'
                  }`}
                >
                  {m.role === 'user' ? (
                    m.text
                  ) : typing ? (
                    /* Mientras se revela el texto se pinta plano (nunca
                       markdown a medias); un clic completa al instante. */
                    <div
                      className="whitespace-pre-wrap"
                      onClick={finishReveal}
                      title="Clic para mostrar completo"
                    >
                      {typingChunks.map((c, ci) => (
                        <span key={ci} className="entrophy-fade-chunk">
                          {c}
                        </span>
                      ))}
                      <span className="entrophy-type-caret" aria-hidden>
                        ▍
                      </span>
                    </div>
                  ) : (
                    <div className="entrophy-md">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                        {m.text}
                      </ReactMarkdown>
                    </div>
                  )}
                </div>
              </div>

              {/* Acciones en hover en cada respuesta de Entrophy
                  (Copiar siempre; Regenerar/Reintentar solo en la
                  última y sin streaming). Chips de seguimiento solo
                  al final del hilo. */}
              {m.role === 'assistant' && (
                <div className="ml-1 flex flex-col gap-2">
                  <MessageActions
                    text={m.text}
                    canRegenerate={isLast && !pending && !isError}
                    onRegenerate={
                      isLast
                        ? () => send(lastUserText.current ?? undefined, { regenerate: true })
                        : undefined
                    }
                    isError={isLast && isError}
                    onRetry={
                      isLast && lastUserText.current
                        ? () => send(lastUserText.current ?? undefined, { regenerate: true })
                        : undefined
                    }
                  />
                  {isLast && !pending && !isError && (
                    <FollowUpChips
                      text={m.text}
                      onPick={(t) => {
                        setInput(t);
                        setSlashOpen(false);
                        requestAnimationFrame(() => {
                          taRef.current?.focus();
                          autoGrow(taRef.current!);
                        });
                      }}
                    />
                  )}
                </div>
              )}

              {/* Modo ensayo: respuestas alternativas de otros modelos */}
              {m.role === 'assistant' && m.ensemble && (
                <div className="ml-1 space-y-2 border-l-2 border-[#a3b545]/25 pl-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Ensayo — mismo mensaje, otros modelos
                  </p>
                  {m.ensemble.map((alt) => (
                    <div
                      key={alt.model}
                      className="rounded-2xl border border-space-border bg-space-deep/60 px-4 py-3"
                    >
                      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-[#cfe08a]">
                        {alt.label}
                      </p>
                      <div className="entrophy-md text-sm leading-relaxed text-bone">
                        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
                          {alt.reply}
                        </ReactMarkdown>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            );
          })}

          {/* Indicador de pensamiento */}
          {pending && (
            <div className="flex justify-start entrophy-msg-ai-in">
              <div className="entrophy-msg-ai entrophy-thinking flex items-center gap-2.5 rounded-2xl px-4 py-3">
                <EntrophyOrb size={22} thinking />
                {/* key por texto: cada frase nueva monta y reproduce la
                    micro-transición de entrada/salida (~150ms) */}
                <span key={thinkText} className="entrophy-think-text min-w-[9rem] text-xs text-muted">
                  {thinkText}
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
          {/* Ancla de scroll: overflow-anchor auto solo cuando el usuario
              está pegado al fondo (showJump=false); si subió a leer se
              desactiva para que el browser no pelee su posición. */}
          <div
            ref={bottomRef}
            style={{ overflowAnchor: showJump ? 'none' : 'auto' }}
          />
          </div>
          {/* Salto al final cuando el usuario sube a leer */}
          <JumpToBottom visible={showJump} onClick={jumpToBottom} />
        </div>

        {/* Input (solo cuando hay conversación activa) */}
        {!showEmpty && composer}
      </div>

      {/* Modal de personalización */}
      {prefsOpen && prefs && (
        <PrefsModal
          prefs={prefs}
          onClose={() => setPrefsOpen(false)}
          onSaved={(p) => {
            setPrefs(p);
            setPrefsOpen(false);
          }}
        />
      )}
    </div>
  );
}

// ---------- Renderizado Markdown (GFM: tablas, listas, código) ----------

const mdComponents = {
  a: ({ node, ...props }: React.ComponentProps<'a'> & { node?: unknown }) => {
    void node;
    return <a {...props} target="_blank" rel="noreferrer" />;
  },
  // Bloques de código con botón "Copiar" (estilo ChatGPT/Claude)
  pre: ({ node, ...props }: React.ComponentProps<'pre'> & { node?: unknown }) => {
    void node;
    return <PreBlock {...props} />;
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
// Historial agrupado por tiempo (Hoy / Ayer / Últimos 7 días / Anteriores)
// con buscador instantáneo y chats fijados (pin persistido en
// localStorage — el backend aún no tiene columna de pin).

const PINNED_KEY = 'entrophy-pinned-chats';
// Persistencia suave de la bienvenida: último índice de saludo usado
// y últimas sugerencias mostradas (ambos en sessionStorage).
const WELCOME_KEY = 'entrophy-welcome-idx';
const SUGGEST_KEY = 'entrophy-suggest-last';
// Id de la conversación activa: persiste entre recargas para
// restaurar el hilo exacto donde se quedó el operador.
const ACTIVE_CHAT_KEY = 'entrophy-active-chat';

function loadPinned(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function timeGroup(iso: string): string {
  const t = new Date(iso).getTime();
  const now = Date.now();
  const day = 864e5;
  if (now - t < day) return 'Hoy';
  if (now - t < 2 * day) return 'Ayer';
  if (now - t < 7 * day) return 'Últimos 7 días';
  return 'Anteriores';
}

function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 36e5);
  if (h < 1) return 'ahora';
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ayer';
  if (d < 7) return `hace ${d}d`;
  return new Date(iso).toLocaleDateString('es-VE', { day: '2-digit', month: 'short' });
}

function ConversationsSidebar({
  chats,
  chatsReady,
  chatsError,
  onRetry,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onClose,
}: {
  chats: EntrophyChatItem[];
  chatsReady: boolean;
  chatsError?: string | null;
  onRetry?: () => void;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onClose?: () => void;
}) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pinned, setPinned] = useState<string[]>([]);

  // Pins se cargan diferido desde localStorage (evita mismatch de
  // hidratación y setState síncrono en el efecto).
  useEffect(() => {
    queueMicrotask(() => setPinned(loadPinned()));
  }, []);

  const togglePin = (id: string) => {
    setPinned((p) => {
      const next = p.includes(id) ? p.filter((x) => x !== id) : [id, ...p];
      try {
        localStorage.setItem(PINNED_KEY, JSON.stringify(next));
      } catch {
        /* sin persistencia disponible */
      }
      return next;
    });
  };

  const q = query.trim().toLowerCase();
  const visible = q
    ? chats.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          (c.preview ?? '').toLowerCase().includes(q),
      )
    : chats;

  // Fijados primero, luego grupos temporales en orden cronológico.
  const pinnedChats = visible.filter((c) => pinned.includes(c.id));
  const GROUPS = ['Hoy', 'Ayer', 'Últimos 7 días', 'Anteriores'];
  const grouped = GROUPS.map((g) => ({
    label: g,
    items: visible.filter((c) => !pinned.includes(c.id) && timeGroup(c.updated_at) === g),
  })).filter((g) => g.items.length > 0);

  const renderItem = (c: EntrophyChatItem) => (
    <div
      key={c.id}
      className={`group flex items-center gap-2 rounded-xl border border-transparent px-3 py-2.5 transition-colors duration-150 ${
        deletingId === c.id
          ? 'entrophy-bubble-pop'
          : activeId === c.id
            ? 'border-[#a3b545]/40 bg-[#a3b545]/12 shadow-[0_0_16px_rgba(163,181,69,0.12)]'
            : 'hover:border-[#a3b545]/20 hover:bg-white/4'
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
          className="min-w-0 flex-1 rounded-lg border border-[#a3b545]/40 bg-space-deep px-2 py-1 text-xs text-bone outline-none"
          autoFocus
        />
      ) : (
        <button
          type="button"
          onClick={() => onSelect(c.id)}
          className="min-w-0 flex-1 text-left"
          title={c.preview ?? c.title}
        >
          <span className="flex items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-bone">{c.title}</span>
            {pinned.includes(c.id) && (
              <Pin size={10} className="shrink-0 text-[#cfe08a]" aria-label="Fijada" />
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            {c.preview && (
              <span className="truncate text-[10px] text-muted">{c.preview}</span>
            )}
            {/* Micro-badge temporal discreto */}
            <span className="ml-auto shrink-0 text-[9px] text-muted/60">
              {relTime(c.updated_at)}
            </span>
          </span>
        </button>
      )}
      {renamingId !== c.id && (
        <span className="hidden shrink-0 gap-0.5 group-hover:flex items-center">
          <button
            type="button"
            onClick={() => togglePin(c.id)}
            className={`rounded-lg p-1.5 transition-colors ${
              pinned.includes(c.id)
                ? 'text-[#cfe08a]'
                : 'text-muted hover:text-bone hover:bg-white/8'
            }`}
            title={pinned.includes(c.id) ? 'Desfijar' : 'Fijar arriba'}
          >
            <Pin size={12} />
          </button>
          <button
            type="button"
            onClick={() => {
              setRenamingId(c.id);
              setRenameText(c.title);
            }}
            className="rounded-lg p-1.5 text-muted hover:text-bone hover:bg-white/8 transition-colors"
            title="Renombrar"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (deletingId) return;
              setDeletingId(c.id);
              setTimeout(() => void onDelete(c.id), 480);
            }}
            className="rounded-lg p-1.5 text-muted hover:text-red-300 hover:bg-white/8 transition-colors"
            title="Eliminar"
          >
            <Trash2 size={12} />
          </button>
        </span>
      )}
    </div>
  );

  return (
    <div className="entrophy-messages entrophy-sidebar flex h-full w-full flex-col border-r border-[#a3b545]/15">
      <div className="flex items-center justify-between gap-2 border-b border-[#a3b545]/15 px-4 py-3.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#cfe08a]/85">Conversaciones</p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onNew}
            className="flex items-center gap-1 rounded-lg border border-[#a3b545]/25 bg-[#a3b545]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#dce99d] transition-all duration-150 hover:border-[#a3b545]/50 hover:bg-[#a3b545]/20 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a3b545]"
          >
            <MessageSquarePlus size={13} /> Nueva
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar conversaciones"
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone md:hidden"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Buscador instantáneo */}
      <div className="border-b border-[#a3b545]/10 px-3 py-2">
        <div className="flex items-center gap-2 rounded-lg border border-space-border bg-space-deep/60 px-2.5 py-1.5">
          <Search size={12} className="shrink-0 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar conversación…"
            className="w-full bg-transparent text-[11px] text-bone outline-none placeholder:text-muted/60"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
              className="text-muted hover:text-bone"
            >
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {!chatsReady ? (
          <>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="entrophy-shimmer h-11 w-full" />
            ))}
          </>
        ) : chatsError ? (
          <div className="px-2 py-4 text-center">
            <p className="text-[11px] text-red-300">No se pudieron cargar las conversaciones.</p>
            <p className="mt-1 text-[10px] text-muted">{chatsError}</p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="mt-2 rounded-lg border border-[#a3b545]/40 px-3 py-1 text-[11px] font-semibold text-[#cfe08a] transition-colors hover:bg-[#a3b545]/10"
              >
                Reintentar
              </button>
            )}
          </div>
        ) : visible.length === 0 ? (
          <div className="px-2 py-4 text-center">
            <p className="text-[11px] text-muted">
              {q ? 'Sin resultados para la búsqueda.' : 'Sin conversaciones todavía.'}
            </p>
            {!q && <p className="mt-1 text-[10px] text-muted/70">Crea una nueva para empezar</p>}
          </div>
        ) : null}

        {chatsReady && pinnedChats.length > 0 && (
          <div>
            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">
              Fijadas
            </p>
            <div className="space-y-1">{pinnedChats.map(renderItem)}</div>
          </div>
        )}

        {chatsReady &&
          grouped.map((g) => (
            <div key={g.label}>
              <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted/70">
                {g.label}
              </p>
              <div className="space-y-1">{g.items.map(renderItem)}</div>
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
      <div className="entrophy-msg-ai w-full max-w-md rounded-2xl border border-[#a3b545]/30 p-4">
        <p className="flex items-center gap-2 text-xs font-semibold text-[#cfe08a]">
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

// ---------- Modal de personalización de Entrophy ----------

function PrefsModal({
  prefs,
  onClose,
  onSaved,
}: {
  prefs: EntrophyPrefs;
  onClose: () => void;
  onSaved: (p: EntrophyPrefs) => void;
}) {
  const [form, setForm] = useState(prefs);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setSaving(true);
    setError('');
    const r = await entrophySavePrefs(form);
    setSaving(false);
    if (r.ok) onSaved(r.data);
    else setError(r.error);
  }

  const labelCls = 'mb-1 block text-[11px] font-semibold uppercase tracking-wider text-muted';
  const selectCls =
    'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-[#a3b545]';

  return (
    <div className="entrophy-prefs-overlay absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="entrophy-prefs-card entrophy-panel w-full max-w-md space-y-4 p-5">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-2 font-display text-sm font-bold text-[#cfe08a]">
            <Settings size={15} /> Personalizar a Entrophy
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label className={labelCls}>Nombre del asistente</label>
          <input
            value={form.assistant_name}
            onChange={(e) => setForm({ ...form, assistant_name: e.target.value })}
            maxLength={40}
            className={inputCls}
            placeholder="Entrophy"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Tono</label>
            <select
              value={form.tone}
              onChange={(e) => setForm({ ...form, tone: e.target.value as EntrophyPrefs['tone'] })}
              className={selectCls}
            >
              <option value="profesional">Profesional</option>
              <option value="cercano">Cercano</option>
              <option value="formal">Formal</option>
              <option value="casual">Casual</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Verbosidad</label>
            <select
              value={form.verbosity}
              onChange={(e) => setForm({ ...form, verbosity: e.target.value as EntrophyPrefs['verbosity'] })}
              className={selectCls}
            >
              <option value="concisa">Concisa</option>
              <option value="equilibrada">Equilibrada</option>
              <option value="detallada">Detallada</option>
            </select>
          </div>
        </div>

        <div>
          <label className={labelCls}>Instrucciones personalizadas</label>
          <textarea
            value={form.custom_instructions}
            onChange={(e) => setForm({ ...form, custom_instructions: e.target.value })}
            maxLength={2000}
            rows={4}
            placeholder="Ej: Siempre responde en bullet points, enfócate en cobranza, llámame David…"
            className={`${inputCls} resize-y`}
          />
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#a3b545]/25 bg-[#a3b545]/5 p-3">
          <input
            type="checkbox"
            checked={form.feedback_mode}
            onChange={(e) => setForm({ ...form, feedback_mode: e.target.checked })}
            className="mt-0.5 accent-[#a3b545]"
          />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-semibold text-bone">
              <Lightbulb size={14} className="text-[#cfe08a]" /> Modo feedback
            </span>
            <span className="mt-0.5 block text-[11px] text-muted">
              Entrophy opina, cuestiona y propone ideas proactivamente — objetivo y directo,
              sin esperar a que se lo pidas.
            </span>
          </span>
        </label>

        {error && <p className="text-xs text-red-300">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn !py-2 !text-xs">
            Cancelar
          </button>
          <button type="button" onClick={save} disabled={saving} className="btn btn-primary !py-2 !text-xs">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- Selector de modelo (glass dropdown) ----------

const TIER_LABELS = ['Básico', 'Equilibrado', 'Avanzado'];

function ModelPicker({
  value,
  models,
  onChange,
}: {
  value: string;
  models: ModelInfo[];
  onChange: (choice: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const currentLabel =
    value === 'auto'
      ? 'Equilibrado'
      : value === 'fast'
        ? 'Rápido'
        : value === 'max'
          ? 'Max'
          : value === 'ensemble'
            ? 'Ensayo · 2'
            : value === 'orchestra'
              ? 'Orquesta · 4'
              : (models.find((m) => m.id === value)?.label ?? 'Equilibrado');

  const options: { id: string; label: string; desc: string; meta?: string }[] = [
    { id: 'fast', label: 'Rápido', desc: 'El modelo más barato y veloz disponible', meta: '⚡' },
    { id: 'auto', label: 'Equilibrado', desc: 'El orquestador elige calidad/precio según la consulta' },
    { id: 'max', label: 'Max', desc: 'El modelo más capaz disponible, sin escatimar', meta: '★★★' },
    { id: 'ensemble', label: 'Ensayo · 2 modelos', desc: 'Dos modelos responden en paralelo', meta: '×2 costo' },
    { id: 'orchestra', label: 'Orquesta · 4 modelos', desc: 'Cuatro modelos coordinados con estrategias', meta: '×4 costo' },
    ...models.map((m) => ({
      id: m.id,
      label: m.label,
      desc: TIER_LABELS[m.tier] ?? '',
      meta: `$${m.cost.toFixed(2)}/1M`,
    })),
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-all duration-200 ${
          open
            ? 'border-[#a3b545]/60 bg-[#a3b545]/10 text-[#cfe08a]'
            : 'border-space-border bg-white/[0.04] text-muted hover:border-[#a3b545]/40 hover:text-bone'
        }`}
        title="Modelo de IA"
      >
        <Cpu size={13} className={open ? 'text-[#cfe08a]' : 'text-muted'} />
        <span className="max-w-[7.5rem] truncate">{currentLabel}</span>
        <ChevronDown
          size={12}
          className={`transition-transform duration-300 ${open ? 'rotate-180 text-[#cfe08a]' : 'text-muted'}`}
        />
      </button>

      {open && (
        <div className="entrophy-menu absolute right-0 top-full z-[60] mt-2 w-64 overflow-hidden rounded-2xl border border-[#a3b545]/20 bg-[#0b1119]/85 p-1.5 shadow-2xl shadow-black/60">
          <p className="px-2.5 pb-1 pt-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-muted/70">
            Modelo de IA
          </p>
          <div className="max-h-72 space-y-0.5 overflow-y-auto">
            {options.map((o, i) => {
              const selected = value === o.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    onChange(o.id);
                    setOpen(false);
                  }}
                  style={{ animationDelay: `${i * 28}ms` }}
                  className={`entrophy-menu-item group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 ${
                    selected ? 'bg-[#a3b545]/12' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      selected ? 'bg-[#a3b545]/20 text-[#cfe08a]' : 'bg-white/[0.05] text-muted group-hover:text-bone'
                    }`}
                  >
                    {o.id === 'ensemble' ? (
                      <Sparkles size={13} />
                    ) : o.id === 'orchestra' ? (
                      <Layers size={13} />
                    ) : o.id === 'fast' ? (
                      <Zap size={13} />
                    ) : o.id === 'max' ? (
                      <Rocket size={13} />
                    ) : (
                      <Cpu size={13} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-xs font-semibold ${
                        selected ? 'text-[#cfe08a]' : 'text-bone'
                      }`}
                    >
                      {o.label}
                    </span>
                    <span className="block truncate text-[10px] text-muted">{o.desc}</span>
                  </span>
                  {o.meta && (
                    <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-medium text-muted">
                      {o.meta}
                    </span>
                  )}
                  {selected && (
                    <Check size={14} className="entrophy-check-pop shrink-0 text-[#cfe08a]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Panel de funciones avanzadas del orquestador ----------

const STRATEGIES: {
  id: string;
  label: string;
  desc: string;
  icon: typeof Sparkles;
}[] = [
  {
    id: 'compare',
    label: 'Comparar',
    desc: 'Cada modelo responde por su cuenta — ves todas las respuestas y eliges la mejor.',
    icon: Sparkles,
  },
  {
    id: 'synthesize',
    label: 'Sintetizar',
    desc: 'Un modelo juez fusiona las mejores partes de cada respuesta en una sola. Ideal para problemas complejos.',
    icon: GitMerge,
  },
  {
    id: 'refine',
    label: 'Refinar',
    desc: 'Un modelo barato hace el borrador y el más capaz lo pule. Máxima calidad con costo controlado.',
    icon: PenLine,
  },
  {
    id: 'sections',
    label: 'Secciones',
    desc: 'Generaciones extensas: esquema → cada modelo escribe secciones → ensamble final. Ideal para documentos largos.',
    icon: Columns3,
  },
  {
    id: 'split',
    label: 'Dividir',
    desc: 'Divide tu solicitud en sub-preguntas y las responde en paralelo. Resuelve múltiples problemas más rápido.',
    icon: Split,
  },
];

function StrategyPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = STRATEGIES.find((s) => s.id === value) ?? STRATEGIES[0];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-all duration-200 ${
          open || value !== 'compare'
            ? 'border-[#a3b545]/60 bg-[#a3b545]/10 text-[#cfe08a]'
            : 'border-space-border bg-white/[0.04] text-muted hover:border-[#a3b545]/40 hover:text-bone'
        }`}
        title="Funciones avanzadas del orquestador"
      >
        <Wand2 size={13} className={open || value !== 'compare' ? 'text-[#cfe08a]' : 'text-muted'} />
        <span className="max-w-[6.5rem] truncate">{current.label}</span>
        <ChevronDown
          size={12}
          className={`transition-transform duration-300 ${open ? 'rotate-180 text-[#cfe08a]' : 'text-muted'}`}
        />
      </button>

      {open && (
        <div className="entrophy-menu absolute right-0 top-full z-[60] mt-2 w-72 overflow-hidden rounded-2xl border border-[#a3b545]/20 bg-[#0b1119]/85 p-1.5 shadow-2xl shadow-black/60">
          <p className="px-2.5 pb-1 pt-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-muted/70">
            Funciones del orquestador
          </p>
          <div className="max-h-80 space-y-0.5 overflow-y-auto">
            {STRATEGIES.map((s, i) => {
              const selected = value === s.id;
              const Icon = s.icon;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onChange(s.id);
                    setOpen(false);
                  }}
                  style={{ animationDelay: `${i * 30}ms` }}
                  className={`entrophy-menu-item group flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 ${
                    selected ? 'bg-[#a3b545]/12' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      selected ? 'bg-[#a3b545]/20 text-[#cfe08a]' : 'bg-white/[0.05] text-muted group-hover:text-bone'
                    }`}
                  >
                    <Icon size={13} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-xs font-semibold ${
                        selected ? 'text-[#cfe08a]' : 'text-bone'
                      }`}
                    >
                      {s.label}
                    </span>
                    <span className="block text-[10px] leading-snug text-muted">{s.desc}</span>
                  </span>
                  {selected && (
                    <Check size={14} className="entrophy-check-pop mt-1 shrink-0 text-[#cfe08a]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
