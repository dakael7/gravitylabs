'use client';

import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useState } from 'react';

// Botón que alterna el modo pantalla completa del navegador
// sobre el contenedor del chat de Entrophy.
export function PantallaCompletaButton() {
  const [fs, setFs] = useState(false);

  useEffect(() => {
    const onChange = () => setFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const cls =
    'rounded-lg p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-bone';

  return (
    <button
      type="button"
      onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.();
      }}
      title={fs ? 'Salir de pantalla completa' : 'Pantalla completa'}
      aria-label={fs ? 'Salir de pantalla completa' : 'Pantalla completa'}
      className={cls}
    >
      {fs ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
    </button>
  );
}
