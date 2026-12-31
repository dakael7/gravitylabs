'use client';

import { useEffect } from 'react';

// Dispara /api/health cada ~55 minutos mientras el panel está abierto
// (respaldo del cron de Vercel). Solo si pasó suficiente tiempo desde
// la última ejecución en este navegador.
const KEY = 'gl_health_last';
const INTERVAL_MS = 55 * 60 * 1000;

export function HealthPing() {
  useEffect(() => {
    async function ping() {
      try {
        const last = Number(localStorage.getItem(KEY) ?? 0);
        if (Date.now() - last < INTERVAL_MS) return;
        localStorage.setItem(KEY, String(Date.now()));
        await fetch('/api/health', { cache: 'no-store' });
      } catch {
        // Silencioso: el cron del servidor es el respaldo principal.
      }
    }
    void ping();
    const t = setInterval(ping, INTERVAL_MS);
    return () => clearInterval(t);
  }, []);

  return null;
}
