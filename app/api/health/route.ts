import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/app/lib/supabase/server';
import { getSupabaseEnv, getSupabaseServiceKey } from '@/app/lib/supabase/env';
import { requireOperator } from '@/app/admin/actions';
import { runHealthChecks, type HealthResult } from '@/app/admin/lib/healthChecks';
import { notify } from '@/app/admin/lib/notifications';
import { logDebug } from '@/app/admin/lib/debugLog';

// GET /api/health — chequeos de salud programados.
// Acceso: header `Authorization: Bearer $CRON_SECRET` (Vercel Cron)
// o sesión de operador válido (timer del panel admin).
export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const isCron = Boolean(cronSecret) && req.headers.get('authorization') === `Bearer ${cronSecret}`;

  let authenticated = false;
  let supabase: Awaited<ReturnType<typeof createClient>> | ReturnType<typeof createServiceClient>;

  if (isCron) {
    // Cliente service si la key parece JWT real; si no, anon.
    try {
      const { url, anonKey } = getSupabaseEnv();
      const serviceKey = getSupabaseServiceKey();
      supabase = serviceKey.startsWith('eyJ')
        ? createServiceClient(url, serviceKey, { auth: { persistSession: false } })
        : createServiceClient(url, anonKey, { auth: { persistSession: false } });
    } catch {
      supabase = await createClient();
    }
  } else {
    try {
      const ctx = await requireOperator();
      supabase = ctx.supabase;
      authenticated = true;
    } catch {
      return Response.json({ error: 'No autorizado' }, { status: 401 });
    }
  }

  const results = await runHealthChecks(supabase, { authenticated });

  // Fallos reales (los skipped no cuentan): notificación + log.
  const failures = results.filter((r) => !r.ok && !r.skipped);
  for (const f of failures) {
    await notify({
      level: 'critical',
      title: `Health check falló: ${f.label}`,
      body: f.detail ?? 'Sin detalle',
      link: '/admin/debug',
      dedupeKey: `health:${f.id}`,
    });
    await logDebug('health', 'error', `Self-check falló: ${f.label} — ${f.detail ?? ''}`, {
      check: f.id,
      ms: f.ms,
      cron: isCron,
    });
  }
  if (!failures.length) {
    await logDebug('health', 'info', 'Self-check completado sin fallos', {
      checks: results.length,
      cron: isCron,
    });
  }

  return Response.json({ ok: failures.length === 0, results } satisfies {
    ok: boolean;
    results: HealthResult[];
  });
}
