'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

// Toggle de tema claro/oscuro — persiste en localStorage y aplica
// data-theme en <html> (los overrides viven en globals.css).
export function ThemeToggle() {
  const [light, setLight] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setLight(document.documentElement.dataset.theme === 'light');
    });
    return () => cancelAnimationFrame(id);
  }, []);

  function toggle() {
    const next = !light;
    setLight(next);
    document.documentElement.dataset.theme = next ? 'light' : 'dark';
    try {
      localStorage.setItem('gl-theme', next ? 'light' : 'dark');
    } catch {
      // localStorage no disponible (modo privado extremo)
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={light ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
      className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-muted transition-colors hover:bg-white/5 hover:text-bone"
    >
      {light ? <Moon size={15} /> : <Sun size={15} />}
      <span className="max-lg:hidden">{light ? 'Oscuro' : 'Claro'}</span>
    </button>
  );
}
