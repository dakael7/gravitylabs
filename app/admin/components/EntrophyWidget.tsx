'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { AsistenteChat } from '../asistente/AsistenteChat';

// Botón flotante de Entrophy — orbe nebuloso verde oliva.
// Abre un mini-chat con modo pantalla completa; la página completa
// está en /admin/asistente.

const iconBtn =
  'rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone';

export function EntrophyWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);

  // En /admin/asistente el chat ya ocupa toda la página: el FAB y el
  // widget flotante serían redundantes.
  if (pathname === '/admin/asistente') return null;

  const headerExtra = (
    <span className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => setFull((f) => !f)}
        title={full ? 'Volver a ventana' : 'Pantalla completa'}
        aria-label={full ? 'Salir de pantalla completa' : 'Pantalla completa'}
        className={iconBtn}
      >
        {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
      {full && (
        <button
          type="button"
          onClick={() => {
            setFull(false);
            setOpen(false);
          }}
          title="Cerrar Entrophy"
          aria-label="Cerrar Entrophy"
          className={iconBtn}
        >
          <X size={15} />
        </button>
      )}
    </span>
  );

  return (
    <>
      {open && (
        <div
          className={
            full
              ? 'entrophy-panel entrophy-panel-full entrophy-panel-open fixed inset-y-0 right-0 z-40 flex w-full flex-col lg:left-60'
              : 'entrophy-panel entrophy-panel-open fixed bottom-20 right-4 z-40 flex h-[32rem] w-[22rem] max-w-[calc(100vw-2rem)] flex-col max-sm:inset-x-4 max-sm:bottom-4 max-sm:h-[70dvh] max-sm:w-auto'
          }
        >
          <AsistenteChat compact headerExtra={headerExtra} />
        </div>
      )}
      {!full && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Cerrar Entrophy' : 'Abrir Entrophy, asistente IA'}
          className="entrophy-fab fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center"
        >
          <span className="entrophy-orb absolute inset-0" aria-hidden />
          <span className="relative z-10 flex h-full w-full items-center justify-center">
            {open ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1a2410" strokeWidth="2.4" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1a2410" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3z" fill="#1a2410" stroke="none" />
                <circle cx="19" cy="17" r="1.4" fill="#1a2410" stroke="none" />
                <circle cx="5" cy="18" r="1" fill="#1a2410" stroke="none" />
              </svg>
            )}
          </span>
        </button>
      )}
    </>
  );
}
