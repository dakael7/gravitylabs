import { createClient } from '@/app/lib/supabase/server';

// ============================================================
// LOG DE DEPURACIÓN (servidor)
// Inserta en public.debug_logs con el JWT del operador.
// Nunca lanza errores: el logging no debe romper el flujo.
// ============================================================

export type DebugLevel = 'debug' | 'info' | 'warn' | 'error';

export async function logDebug(
  source: string,
  level: DebugLevel,
  message: string,
  meta?: Record<string, unknown>,
) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from('debug_logs').insert({
      operator_id: user?.id ?? null,
      source: source.slice(0, 60),
      level,
      message: message.slice(0, 2000),
      meta: meta ?? null,
    });
  } catch {
    // Silencioso a propósito.
  }
}
