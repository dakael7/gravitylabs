'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { AsistenteChat } from '@/app/admin/asistente/AsistenteChat';

// Ventana de chat rápido con comportamiento de ventana de escritorio:
//   - Posición/tamaño controlados por estado en píxeles { x, y, width, height }
//   - Arrastre exclusivo desde la pill superior (única zona de drag)
//   - Redimensionado desde los 4 bordes y 4 esquinas (8 zonas invisibles)
//   - Maximizar/restaurar guardando y recuperando el rectángulo exacto
//   - Geometría persistida en localStorage
// Listeners de pointermove/pointerup viven en `window` durante el gesto
// para que el puntero no se "suelte" al salir de la ventana.

// Límites estrictos de la ventana: nunca se puede comprimir por debajo
// de estos valores (el input y las sugerencias necesitan ese espacio).
const MIN_WIDTH = 360;
const MIN_HEIGHT = 480;
// Tamaño máximo: viewport - 16px en cada eje.
const maxWidth = () => window.innerWidth - 16;
const maxHeight = () => window.innerHeight - 16;
const PEEK = 48; // px mínimos de la ventana visibles al arrastrar
const LS_KEY = 'entrophy-fastchat-geo-v1';

interface Geo {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface SavedGeo extends Geo {
  maximized: boolean;
}

type ResizeDir = { n: boolean; s: boolean; e: boolean; w: boolean };

interface Gesture {
  kind: 'move' | 'resize';
  dir: ResizeDir;
  startX: number;
  startY: number;
  orig: Geo;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max));

// Geometría inicial: encima de la burbuja (FAB abajo-derecha, ~96px de margen)
function defaultGeo(): Geo {
  const width = 380;
  const height = 520;
  return {
    x: window.innerWidth - width - 24,
    y: window.innerHeight - height - 96,
    width,
    height,
  };
}

function maximizedGeo(): Geo {
  return { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
}

function loadSaved(): SavedGeo | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedGeo>;
    if (
      typeof p.x !== 'number' ||
      typeof p.y !== 'number' ||
      typeof p.width !== 'number' ||
      typeof p.height !== 'number'
    ) {
      return null;
    }
    return {
      x: p.x,
      y: p.y,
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

export function EntrophyFastChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [gesturing, setGesturing] = useState(false);

  // Espejos en refs para que los listeners globales lean valores frescos
  // sin depender del closure del render que inició el gesto.
  const geoRef = useRef<Geo | null>(null);
  const prevGeoRef = useRef<Geo | null>(null);
  const maximizedRef = useRef(false);

  // Normaliza la geometría: mínimos/máximos y al menos PEEK px visibles.
  const clampGeo = (g: Geo): Geo => ({
    x: clamp(g.x, PEEK - g.width, window.innerWidth - PEEK),
    y: clamp(g.y, 0, window.innerHeight - PEEK),
    width: clamp(g.width, MIN_WIDTH, maxWidth()),
    height: clamp(g.height, MIN_HEIGHT, maxHeight()),
  });

  const commitGeo = (next: Geo) => {
    const c = clampGeo(next);
    geoRef.current = c;
    setGeo(c);
  };

  // Restaura geometría guardada (diferido para no cascadear renders).
  useEffect(() => {
    const saved = loadSaved();
    if (!saved) return;
    queueMicrotask(() => {
      prevGeoRef.current = { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
      if (saved.maximized) {
        maximizedRef.current = true;
        setMaximized(true);
        commitGeo(maximizedGeo());
      } else {
        commitGeo({ x: saved.x, y: saved.y, width: saved.width, height: saved.height });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si el viewport cambia, re-maximiza o re-acota la ventana a pantalla.
  useEffect(() => {
    const onResize = () => {
      if (maximizedRef.current) {
        commitGeo(maximizedGeo());
      } else if (geoRef.current) {
        commitGeo(geoRef.current);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Inicia un gesto (move o resize). Los listeners viven en `window`
  // hasta pointerup/pointercancel: el gesto sobrevive aunque el puntero
  // salga de la ventana.
  const beginGesture = (e: React.PointerEvent, gesture: Gesture, cursor: string) => {
    if (e.button !== 0 || maximizedRef.current) return;
    e.preventDefault();
    // Pointer capture sobre el elemento que inició el gesto: los eventos
    // siguen llegando aunque el puntero salga rápido de la hitbox.
    // Los listeners de window igualmente reciben los eventos burbujeados.
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Navegadores sin soporte: los listeners de window cubren el gesto.
    }
    const orig = geoRef.current ?? defaultGeo();
    commitGeo(orig);
    // El gesto parte de la geometría ya normalizada (clampGeo).
    gesture.orig = geoRef.current ?? gesture.orig;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = cursor;
    setGesturing(true);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - gesture.startX;
      const dy = ev.clientY - gesture.startY;
      const o = gesture.orig;

      if (gesture.kind === 'move') {
        commitGeo({ x: o.x + dx, y: o.y + dy, width: o.width, height: o.height });
        return;
      }

      // Resize: cada eje se calcula en un solo paso con clamp sobre el
      // tamaño inicial (startW/startH = gesture.orig) y el delta del
      // puntero. Para los lados izquierdos/superiores primero se acota
      // nextW/nextH y luego se deriva x/y, de modo que el borde opuesto
      // permanece anclado y nunca se rompe el resize.
      const startW = o.width;
      const startH = o.height;
      const maxW = maxWidth();
      const maxH = maxHeight();

      let nextW = startW;
      let nextH = startH;
      if (gesture.dir.e) nextW = clamp(startW + dx, MIN_WIDTH, maxW);
      if (gesture.dir.w) nextW = clamp(startW - dx, MIN_WIDTH, maxW);
      if (gesture.dir.s) nextH = clamp(startH + dy, MIN_HEIGHT, maxH);
      if (gesture.dir.n) nextH = clamp(startH - dy, MIN_HEIGHT, maxH);

      const width = gesture.dir.e || gesture.dir.w ? nextW : startW;
      const height = gesture.dir.s || gesture.dir.n ? nextH : startH;
      const x = gesture.dir.w ? o.x + (startW - nextW) : o.x;
      const y = gesture.dir.n ? o.y + (startH - nextH) : o.y;
      commitGeo({ x, y, width, height });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      setGesturing(false);
      if (geoRef.current) saveGeo(geoRef.current, maximizedRef.current);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startMove = (e: React.PointerEvent) => {
    const orig = geoRef.current ?? defaultGeo();
    beginGesture(
      e,
      {
        kind: 'move',
        dir: { n: false, s: false, e: false, w: false },
        startX: e.clientX,
        startY: e.clientY,
        orig,
      },
      'grabbing',
    );
  };

  const startResize = (e: React.PointerEvent, dir: ResizeDir, cursor: string) => {
    e.stopPropagation();
    const orig = geoRef.current ?? defaultGeo();
    beginGesture(
      e,
      { kind: 'resize', dir, startX: e.clientX, startY: e.clientY, orig },
      cursor,
    );
  };

  const toggleMaximize = () => {
    if (maximizedRef.current) {
      maximizedRef.current = false;
      setMaximized(false);
      const restore = prevGeoRef.current ?? defaultGeo();
      commitGeo(restore);
      if (geoRef.current) saveGeo(geoRef.current, false);
    } else {
      prevGeoRef.current = geoRef.current ?? defaultGeo();
      maximizedRef.current = true;
      setMaximized(true);
      commitGeo(maximizedGeo());
      saveGeo(prevGeoRef.current, true);
    }
  };

  // Al abrir por primera vez, coloca la ventana encima de la burbuja.
  const handleFab = () => {
    if (!open) {
      if (geoRef.current) {
        commitGeo(geoRef.current); // re-acota por si el viewport cambió
      } else {
        commitGeo(defaultGeo());
      }
    }
    setOpen((o) => !o);
  };

  // En la página dedicada de la IA no mostramos la burbuja flotante
  if (pathname === '/admin/asistente') return null;

  const edge = 'absolute z-50 bg-transparent';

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
        className={`fixed z-[60] flex flex-col overflow-hidden rounded-3xl border border-[#a3b545]/30 bg-[#070b14]/95 shadow-[0_24px_70px_rgba(0,0,0,0.75),0_0_40px_rgba(163,181,69,0.16)] backdrop-blur-2xl
          ${gesturing ? '' : 'transition-all duration-300 ease-out'}
          ${
            open
              ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
              : 'pointer-events-none translate-y-4 scale-95 opacity-0'
          }`}
        style={
          geo
            ? {
                left: geo.x,
                top: geo.y,
                width: geo.width,
                height: geo.height,
                // Red de seguridad: el contenedor nunca baja de los mínimos.
                minWidth: MIN_WIDTH,
                minHeight: MIN_HEIGHT,
              }
            : {
                left: -9999,
                top: -9999,
                width: 380,
                height: 520,
                minWidth: MIN_WIDTH,
                minHeight: MIN_HEIGHT,
                visibility: 'hidden',
              }
        }
      >
        {/* Hitbox de arrastre: zona amplia (w-36 h-8) encima de la
            cabecera con la píldora visual pequeña centrada. Es la única
            zona que inicia el drag; el header completo queda libre para
            sus controles. z-30 queda por debajo de los handles (z-50). */}
        <div
          onPointerDown={startMove}
          aria-label="Arrastrar ventana"
          title="Arrastrar"
          className={`group absolute left-1/2 top-0 z-30 flex h-8 w-36 -translate-x-1/2 cursor-grab touch-none select-none items-start justify-center ${
            gesturing ? 'cursor-grabbing' : ''
          }`}
        >
          <div
            className={`mt-1 h-1.5 w-10 rounded-full bg-white/15 transition-colors group-hover:bg-white/30 ${
              gesturing ? 'bg-white/30' : ''
            }`}
          />
        </div>

        <div className="min-h-0 flex-1">
          <AsistenteChat
            compact
            headerExtra={
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={toggleMaximize}
                  title={maximized ? 'Restaurar' : 'Maximizar'}
                  aria-label={maximized ? 'Restaurar ventana' : 'Maximizar ventana'}
                  className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
                >
                  {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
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
        </div>

        {/* Zonas de redimensionado: 4 bordes (6px) + 4 esquinas (14px) */}
        {!maximized && (
          <>
            {/* Borde superior dividido en dos segmentos: el hueco
                central (calc 50% ± 4.5rem) coincide con la hitbox de
                arrastre (w-36) para que el drag siempre gane ahí. */}
            <div
              className={`${edge} left-0 top-0 h-1.5 w-[calc(50%_-_4.5rem)] cursor-ns-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: true, s: false, e: false, w: false }, 'ns-resize')}
            />
            <div
              className={`${edge} right-0 top-0 h-1.5 w-[calc(50%_-_4.5rem)] cursor-ns-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: true, s: false, e: false, w: false }, 'ns-resize')}
            />
            <div
              className={`${edge} bottom-0 left-2 right-2 h-1.5 cursor-ns-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: false, s: true, e: false, w: false }, 'ns-resize')}
            />
            <div
              className={`${edge} bottom-2 left-0 top-2 w-1.5 cursor-ew-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: false, s: false, e: false, w: true }, 'ew-resize')}
            />
            <div
              className={`${edge} bottom-2 right-0 top-2 w-1.5 cursor-ew-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: false, s: false, e: true, w: false }, 'ew-resize')}
            />
            <div
              className={`${edge} left-0 top-0 h-3.5 w-3.5 cursor-nwse-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: true, s: false, e: false, w: true }, 'nwse-resize')}
            />
            <div
              className={`${edge} right-0 top-0 h-3.5 w-3.5 cursor-nesw-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: true, s: false, e: true, w: false }, 'nesw-resize')}
            />
            <div
              className={`${edge} bottom-0 left-0 h-3.5 w-3.5 cursor-nesw-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: false, s: true, e: false, w: true }, 'nesw-resize')}
            />
            <div
              className={`${edge} bottom-0 right-0 h-3.5 w-3.5 cursor-nwse-resize touch-none`}
              onPointerDown={(e) => startResize(e, { n: false, s: true, e: true, w: false }, 'nwse-resize')}
            />
          </>
        )}
      </div>

      {/* Burbuja flotante */}
      <button
        type="button"
        onClick={handleFab}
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
