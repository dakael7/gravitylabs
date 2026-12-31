'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { AsistenteChat } from '@/app/admin/asistente/AsistenteChat';

// Ventana de chat rápido con comportamiento de ventana de escritorio:
// draggable desde la cabecera, redimensionable desde bordes/esquinas,
// maximizable y con geometría persistida en localStorage.
// En pantallas < lg se conserva el comportamiento de hoja inferior.

const MIN_W = 340;
const MIN_H = 420;
const MAX_INSET = 24; // tamaño máximo: viewport - 24
const MAX_MARGIN = 12; // margen al maximizar
const PEEK = 48; // px mínimos de la ventana visibles al arrastrar
const LS_KEY = 'entrophy-fastchat-geo-v1';

interface Geo {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface SavedGeo extends Geo {
  maximized: boolean;
}

type ResizeDir = { n: boolean; s: boolean; e: boolean; w: boolean };

interface Gesture {
  id: number;
  mode: 'move' | 'resize';
  dir: ResizeDir;
  startX: number;
  startY: number;
  orig: Geo;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max));

function defaultGeo(): Geo {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(410, vw - MAX_INSET * 2);
  const height = Math.min(620, vh * 0.76, vh - MAX_INSET * 2);
  return {
    left: vw - MAX_INSET - width,
    top: Math.max(8, vh - 96 - height),
    width,
    height,
  };
}

function loadSaved(): SavedGeo | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedGeo>;
    if (
      typeof p.left !== 'number' ||
      typeof p.top !== 'number' ||
      typeof p.width !== 'number' ||
      typeof p.height !== 'number'
    ) {
      return null;
    }
    return {
      left: p.left,
      top: p.top,
      width: p.width,
      height: p.height,
      maximized: p.maximized === true,
    };
  } catch {
    return null;
  }
}

function saveGeo(g: Geo, maximized: boolean) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ ...g, maximized }));
  } catch {
    // localStorage no disponible: la geometría simplemente no persiste.
  }
}

// Localiza la cabecera del chat (renderizada por AsistenteChat) por su
// clase distintiva de borde, sin acoplar el código de ese componente.
function findHeader(win: HTMLElement): HTMLElement | null {
  return win.querySelector<HTMLElement>('[class*="border-[#a3b545]/15"]');
}

const INTERACTIVE =
  'button, a, input, select, textarea, [role="button"], [contenteditable="true"], summary';

export function EntrophyFastChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [maximized, setMaximized] = useState(false);

  const winRef = useRef<HTMLDivElement>(null);
  const geoRef = useRef<Geo>({ left: 0, top: 0, width: 410, height: 600 });
  const prevGeoRef = useRef<Geo | null>(null);
  const gestureRef = useRef<Gesture | null>(null);

  // Detecta viewport de escritorio (donde aplica el modo ventana)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setIsDesktop(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  const applyGeo = (g: Geo) => {
    const el = winRef.current;
    if (!el) return;
    el.style.left = `${g.left}px`;
    el.style.top = `${g.top}px`;
    el.style.width = `${g.width}px`;
    el.style.height = `${g.height}px`;
    geoRef.current = g;
  };

  const applyMaximized = () => {
    const el = winRef.current;
    if (!el) return;
    const w = window.innerWidth - MAX_MARGIN * 2;
    const h = window.innerHeight - MAX_MARGIN * 2;
    el.style.left = `${MAX_MARGIN}px`;
    el.style.top = `${MAX_MARGIN}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  };

  const clampGeoToViewport = (g: Geo): Geo => ({
    left: clamp(g.left, PEEK - g.width, window.innerWidth - PEEK),
    top: clamp(g.top, 0, window.innerHeight - PEEK),
    width: clamp(g.width, MIN_W, window.innerWidth - MAX_INSET),
    height: clamp(g.height, MIN_H, window.innerHeight - MAX_INSET),
  });

  // Inicializa geometría (localStorage o defecto) y la mantiene dentro
  // del viewport al cambiar el tamaño de la ventana del navegador.
  useEffect(() => {
    const el = winRef.current;
    if (!el) return;

    if (!isDesktop) {
      // Móvil: restaurar las clases responsivas (sin geometría inline)
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
      el.style.height = '';
      return;
    }

    const saved = loadSaved();
    geoRef.current = saved
      ? clampGeoToViewport({ ...saved })
      : defaultGeo();
    prevGeoRef.current = null;
    // El estado maximizado se refleja en el icono; se restaura desde
    // localStorage de forma diferida para no causar renders en cascada.
    queueMicrotask(() => setMaximized(saved?.maximized ?? false));

    if (saved?.maximized) {
      applyMaximized();
    } else {
      applyGeo(geoRef.current);
    }

    const onResize = () => {
      if (maximized) {
        applyMaximized();
      } else {
        applyGeo(clampGeoToViewport(geoRef.current));
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop]);

  // La cabecera necesita touch-action:none para que el drag táctil no
  // lo capture el scroll del navegador. Se aplica sobre el nodo DOM que
  // renderiza AsistenteChat (sin modificar ese componente).
  useEffect(() => {
    const el = winRef.current;
    if (!el) return;
    const header = findHeader(el);
    if (header) {
      header.style.touchAction = 'none';
      header.style.cursor = 'grab';
    }
  }, []);

  const endGesture = (el: HTMLElement) => {
    gestureRef.current = null;
    el.style.transition = '';
    el.style.cursor = '';
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    saveGeo(geoRef.current, maximized);
  };

  const beginGesture = (
    e: React.PointerEvent,
    mode: 'move' | 'resize',
    dir: ResizeDir,
    cursor: string,
  ) => {
    if (e.button !== 0 || !isDesktop || maximized) return;
    const el = winRef.current;
    if (!el) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    gestureRef.current = {
      id: e.pointerId,
      mode,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...geoRef.current },
    };
    el.style.transition = 'none';
    document.body.style.userSelect = 'none';
    document.body.style.cursor = cursor;
  };

  const onWindowPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDesktop || maximized || e.button !== 0) return;
    const el = winRef.current;
    if (!el) return;
    const header = findHeader(el);
    if (!header || !header.contains(e.target as Node)) return;
    // Los controles del header (sidebar, selector de modelo, bombilla,
    // ajustes, expandir, cerrar) deben seguir respondiendo a un clic.
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    beginGesture(e, 'move', { n: false, s: false, e: false, w: false }, 'grabbing');
  };

  const onHandlePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    dir: ResizeDir,
    cursor: string,
  ) => {
    e.stopPropagation();
    beginGesture(e, 'resize', dir, cursor);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    const el = winRef.current;
    if (!g || !el || e.pointerId !== g.id) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (g.mode === 'move') {
      const left = clamp(g.orig.left + dx, PEEK - g.orig.width, vw - PEEK);
      const top = clamp(g.orig.top + dy, 0, vh - PEEK);
      applyGeo({ ...g.orig, left, top });
      return;
    }

    let width = g.orig.width;
    let height = g.orig.height;
    if (g.dir.e) width = g.orig.width + dx;
    if (g.dir.w) width = g.orig.width - dx;
    if (g.dir.s) height = g.orig.height + dy;
    if (g.dir.n) height = g.orig.height - dy;
    width = clamp(width, MIN_W, vw - MAX_INSET);
    height = clamp(height, MIN_H, vh - MAX_INSET);

    // Bordes opuestos anclados: al tirar de un borde izquierdo o
    // superior, left/top se ajustan para que el contrario no se mueva.
    let left = g.orig.left;
    let top = g.orig.top;
    if (g.dir.w) left = g.orig.left + g.orig.width - width;
    if (g.dir.n) top = g.orig.top + g.orig.height - height;
    left = clamp(left, PEEK - width, vw - PEEK);
    top = clamp(top, 0, vh - PEEK);

    applyGeo({ left, top, width, height });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = winRef.current;
    if (!el || !gestureRef.current || e.pointerId !== gestureRef.current.id) return;
    endGesture(el);
  };

  const toggleMaximize = () => {
    const el = winRef.current;
    if (!el || !isDesktop) return;
    if (!maximized) {
      prevGeoRef.current = { ...geoRef.current };
      setMaximized(true);
      applyMaximized();
      saveGeo(prevGeoRef.current, true);
    } else {
      setMaximized(false);
      const restore = prevGeoRef.current ?? defaultGeo();
      applyGeo(clampGeoToViewport(restore));
      saveGeo(geoRef.current, false);
    }
  };

  // Al abrir, garantiza que la ventana sea visible dentro del viewport.
  useEffect(() => {
    if (!open || !isDesktop || maximized) return;
    applyGeo(clampGeoToViewport(geoRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // En la página dedicada de la IA no mostramos la burbuja flotante
  if (pathname === '/admin/asistente') return null;

  const handleBase =
    'absolute z-40 hidden lg:block bg-transparent';

  return (
    <>
      {/* Scrim sutil solo en móvil cuando el panel está abierto */}
      {open && (
        <button
          type="button"
          aria-label="Cerrar chat rápido"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[55] bg-black/55 backdrop-blur-[2px] lg:hidden"
        />
      )}

      {/* Ventana de chat rápido (se mantiene montada para no perder el hilo) */}
      <div
        ref={winRef}
        onPointerDown={onWindowPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`fixed z-[60] flex flex-col overflow-hidden border border-[#a3b545]/30 bg-[#070b14]/95 shadow-[0_24px_70px_rgba(0,0,0,0.75),0_0_40px_rgba(163,181,69,0.16)] backdrop-blur-2xl transition-all duration-300 ease-out
          inset-x-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] h-[min(74dvh,600px)] rounded-3xl
          lg:inset-x-auto lg:bottom-24 lg:right-6 lg:h-[min(76dvh,620px)] lg:w-[410px]
          ${
            open
              ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-4 scale-95 opacity-0'
          }`}
      >
        <AsistenteChat
          compact
          headerExtra={
            <div className="flex items-center gap-0.5">
              {isDesktop && (
                <button
                  type="button"
                  onClick={toggleMaximize}
                  title={maximized ? 'Restaurar' : 'Maximizar'}
                  aria-label={maximized ? 'Restaurar ventana' : 'Maximizar ventana'}
                  className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
                >
                  {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Minimizar"
                aria-label="Minimizar chat rápido"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
              >
                <X size={16} />
              </button>
            </div>
          }
        />

        {/* Handles de redimensionado (solo escritorio, ventana normal) */}
        {isDesktop && !maximized && (
          <>
            {/* Bordes */}
            <div
              className={`${handleBase} left-3 right-3 top-0 h-1.5 cursor-ns-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: true, s: false, e: false, w: false }, 'ns-resize')}
            />
            <div
              className={`${handleBase} bottom-0 left-3 right-3 h-1.5 cursor-ns-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: false, s: true, e: false, w: false }, 'ns-resize')}
            />
            <div
              className={`${handleBase} bottom-3 left-0 top-3 w-1.5 cursor-ew-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: false, s: false, e: false, w: true }, 'ew-resize')}
            />
            <div
              className={`${handleBase} bottom-3 right-0 top-3 w-1.5 cursor-ew-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: false, s: false, e: true, w: false }, 'ew-resize')}
            />
            {/* Esquinas */}
            <div
              className={`${handleBase} left-0 top-0 h-3.5 w-3.5 cursor-nwse-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: true, s: false, e: false, w: true }, 'nwse-resize')}
            />
            <div
              className={`${handleBase} right-0 top-0 h-3.5 w-3.5 cursor-nesw-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: true, s: false, e: true, w: false }, 'nesw-resize')}
            />
            <div
              className={`${handleBase} bottom-0 left-0 h-3.5 w-3.5 cursor-nesw-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: false, s: true, e: false, w: true }, 'nesw-resize')}
            />
            <div
              className={`${handleBase} bottom-0 right-0 h-3.5 w-3.5 cursor-nwse-resize`}
              onPointerDown={(e) => onHandlePointerDown(e, { n: false, s: true, e: true, w: false }, 'nwse-resize')}
            />
          </>
        )}
      </div>

      {/* Burbuja flotante */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Cerrar Entrophy' : 'Abrir chat rápido con Entrophy'}
        title="Fast chat con Entrophy"
        className="entrophy-fab fixed bottom-[calc(4.85rem+env(safe-area-inset-bottom))] right-4 z-[60] lg:bottom-6 lg:right-6"
      >
        {open ? (
          <X size={22} className="text-[#dce99d]" />
        ) : (
          <span className="entrophy-orb" style={{ width: 32, height: 32 }} aria-hidden />
        )}
      </button>
    </>
  );
}
