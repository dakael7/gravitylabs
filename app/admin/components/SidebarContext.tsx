'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

// Estado compartido del sidebar del panel: colapsado (rail de iconos)
// o expandido. Se persiste en localStorage para recordar la preferencia
// entre sesiones. MainArea lo consume para ajustar su margen (lg:ml-*).
const SidebarCtx = createContext<{ collapsed: boolean; toggle: () => void }>({
  collapsed: false,
  toggle: () => {},
});

const STORAGE_KEY = 'gravity_sidebar_collapsed';

export function SidebarProvider({ children }: { children: ReactNode }) {
  // Inicial siempre expandido en SSR/primer render para evitar mismatch
  // de hidratación; el valor guardado se aplica en efecto post-mount.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    // rAF difiere la lectura de localStorage fuera del render inicial
    // (evita mismatch de hidratación y setState síncrono en el efecto).
    const id = requestAnimationFrame(() => {
      try {
        if (localStorage.getItem(STORAGE_KEY) === '1') setCollapsed(true);
      } catch {
        /* sin persistencia disponible */
      }
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        /* sin persistencia disponible */
      }
      return next;
    });
  }, []);

  return <SidebarCtx.Provider value={{ collapsed, toggle }}>{children}</SidebarCtx.Provider>;
}

export function useSidebar() {
  return useContext(SidebarCtx);
}
