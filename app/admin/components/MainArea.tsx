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
      <main className="h-dvh flex-1 pt-12 pb-[env(safe-area-inset-bottom)] lg:ml-60 lg:pt-0">
        <div className="h-full">{children}</div>
      </main>
    );
  }

  return (
    <main className="flex-1 px-4 pb-16 pt-20 sm:px-8 lg:ml-60 lg:px-10 lg:pt-8">
      <div className="mx-auto max-w-6xl">{children}</div>
    </main>
  );
}
