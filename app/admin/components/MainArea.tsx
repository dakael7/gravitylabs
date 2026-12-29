'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

// Envuelve el <main> del panel. La página de Entrophy (/admin/asistente)
// va a sangrado completo: sin padding ni max-width, para que el chat
// ocupe todo el área visible como un chatbot dedicado.
export function MainArea({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const bleed = pathname === '/admin/asistente';

  if (bleed) {
    return (
      <main className="h-dvh min-w-0 flex-1 overflow-x-hidden pb-[calc(4.15rem+env(safe-area-inset-bottom))] lg:ml-60 lg:pb-0 lg:pt-0">
        <div className="h-full">{children}</div>
      </main>
    );
  }

  return (
    <main className="min-w-0 flex-1 overflow-x-hidden px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-5 sm:px-8 lg:ml-60 lg:px-10 lg:pb-12 lg:pt-8">
      <div className="mx-auto max-w-6xl min-w-0">{children}</div>
    </main>
  );
}
