'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useSidebar } from './SidebarContext';

// Envuelve el <main> del panel. La página de Entrophy (/admin/asistente)
// va a sangrado completo: sin padding ni max-width, para que el chat
// ocupe todo el área visible como un chatbot dedicado.
// El margen izquierdo sigue al estado del sidebar (expandido 240px /
// rail 68px) con la misma transición de ancho.
export function MainArea({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { collapsed } = useSidebar();
  const bleed = pathname === '/admin/asistente';
  const margin = collapsed ? 'lg:ml-[68px]' : 'lg:ml-60';

  if (bleed) {
    return (
      <main
        className={`h-dvh min-w-0 flex-1 overflow-x-hidden pb-[calc(4.15rem+env(safe-area-inset-bottom))] pt-0 transition-[margin] duration-200 ease-out lg:pb-0 ${margin}`}
      >
        <div className="h-full">{children}</div>
      </main>
    );
  }

  return (
    <main
      className={`h-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] pt-5 transition-[margin] duration-200 ease-out sm:px-8 lg:h-auto lg:overflow-y-visible lg:px-10 lg:pb-12 lg:pt-8 ${margin}`}
    >
      <div className="mx-auto max-w-6xl min-w-0">{children}</div>
    </main>
  );
}
