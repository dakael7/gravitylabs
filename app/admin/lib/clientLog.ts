// Log desde el navegador hacia /api/debug-log (fire-and-forget).
// Nunca lanza errores ni bloquea la UI.

export type ClientLogLevel = 'debug' | 'info' | 'warn' | 'error';

export function logClient(
  source: string,
  level: ClientLogLevel,
  message: string,
  meta?: Record<string, unknown>,
) {
  try {
    void fetch('/api/debug-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source, level, message, meta }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Silencioso.
  }
}
