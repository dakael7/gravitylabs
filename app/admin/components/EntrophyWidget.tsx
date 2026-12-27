'use client';

import { useState } from 'react';
import { AsistenteChat } from '../asistente/AsistenteChat';

// Botón flotante de Entrophy — aparece en todas las páginas /admin.
// Abre un mini-chat; la página completa está en /admin/asistente.

export function EntrophyWidget() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {open && (
        <div className="fixed bottom-20 right-4 z-40 flex h-[32rem] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-space-border shadow-2xl shadow-black/50 max-sm:inset-x-4 max-sm:bottom-4 max-sm:h-[70dvh] max-sm:w-auto">
          <AsistenteChat compact />
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Cerrar Entrophy' : 'Abrir Entrophy, asistente IA'}
        className="fixed bottom-4 right-4 z-40 flex h-14 w-14 items-center justify-center rounded-full transition-transform hover:scale-105"
        style={{
          background: 'radial-gradient(circle at 32% 30%, #e8f5b0 0%, #a3b545 45%, #5c6e2e 100%)',
          boxShadow: '0 0 20px rgba(163,181,69,0.5), 0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        {open ? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1a2410" strokeWidth="2.4" strokeLinecap="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        ) : (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1a2410" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3z" fill="#1a2410" stroke="none" />
            <circle cx="19" cy="17" r="1.4" fill="#1a2410" stroke="none" />
            <circle cx="5" cy="18" r="1" fill="#1a2410" stroke="none" />
          </svg>
        )}
      </button>
    </>
  );
}
