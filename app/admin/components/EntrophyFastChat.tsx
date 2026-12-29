'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Maximize2, X } from 'lucide-react';
import { AsistenteChat } from '@/app/admin/asistente/AsistenteChat';

export function EntrophyFastChat() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // En la página dedicada de la IA no mostramos la burbuja flotante
  if (pathname === '/admin/asistente') return null;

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
              <Link
                href="/admin/asistente"
                onClick={() => setOpen(false)}
                title="Abrir en pantalla completa"
                className="rounded-lg p-1.5 text-muted transition-colors hover:bg-white/10 hover:text-bone"
              >
                <Maximize2 size={15} />
              </Link>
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
