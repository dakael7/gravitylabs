import type { SupabaseClient } from '@supabase/supabase-js';
import { list } from '@vercel/blob';
import { availableModels, cheapestModel, chatComplete } from './ai-client';

// ============================================================
// CHEQUEOS DE SALUD — compartidos entre /api/health (cron y
// timer del panel) y el panel de debug.
// Las pruebas que requieren sesión se omiten si no hay operador.
// ============================================================

export interface HealthResult {
  id: string;
  label: string;
  ok: boolean;
  skipped?: boolean;
  detail?: string;
  ms: number;
}

async function timed(fn: () => Promise<string | undefined>): Promise<{ ok: boolean; detail?: string; ms: number }> {
  const t0 = Date.now();
  try {
    const detail = await fn();
    return { ok: true, detail, ms: Date.now() - t0 };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      ms: Date.now() - t0,
    };
  }
}

export async function runHealthChecks(
  supabase: SupabaseClient,
  opts: { authenticated: boolean },
): Promise<HealthResult[]> {
  const results: HealthResult[] = [];

  const push = async (id: string, label: string, fn: () => Promise<string | undefined>, needsAuth = false) => {
    if (needsAuth && !opts.authenticated) {
      results.push({ id, label, ok: true, skipped: true, detail: 'requiere sesión', ms: 0 });
      return;
    }
    const r = await timed(fn);
    results.push({ id, label, ...r });
  };

  await push('supabase_db', 'Supabase DB', async () => {
    const { count, error } = await supabase
      .from('download_suites')
      .select('id', { count: 'exact', head: true });
    if (error) throw new Error(error.message);
    return `${count ?? 0} suites`;
  });

  await push('operators_db', 'Operadores (auth)', async () => {
    const { count, error } = await supabase
      .from('operators')
      .select('id', { count: 'exact', head: true });
    if (error) throw new Error(error.message);
    return `${count ?? 0} operadores`;
  }, true);

  await push('descargas_catalog', 'Catálogo descargas', async () => {
    const [s, a, r] = await Promise.all([
      supabase.from('download_suites').select('id', { count: 'exact', head: true }),
      supabase.from('download_apps').select('id', { count: 'exact', head: true }),
      supabase.from('download_releases').select('id', { count: 'exact', head: true }),
    ]);
    const err = s.error ?? a.error ?? r.error;
    if (err) throw new Error(err.message);
    return `${s.count ?? 0} suites · ${a.count ?? 0} apps · ${r.count ?? 0} releases`;
  });

  await push('debug_logs_table', 'Tabla debug_logs', async () => {
    const { count, error } = await supabase
      .from('debug_logs')
      .select('id', { count: 'exact', head: true });
    if (error) throw new Error(error.message);
    return `${count ?? 0} eventos`;
  }, true);

  await push('vercel_blob', 'Vercel Blob', async () => {
    if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN no definida');
    const res = await list({ limit: 1 });
    return `${res.blobs.length} blob(s) en muestra`;
  });

  await push('entrophy_models', 'Modelos Entrophy', async () => {
    const models = availableModels();
    if (!models.length) throw new Error('Sin modelos configurados');
    return `${models.length} modelos · barato: ${cheapestModel()?.id ?? '?'}`;
  });

  await push('entrophy_ping', 'Ping Entrophy', async () => {
    const cheap = cheapestModel();
    if (!cheap) throw new Error('Sin modelo disponible');
    const { result } = await chatComplete([cheap], {
      system: 'Responde solo: ok',
      messages: [{ role: 'user', text: 'ping' }],
      tools: [],
      temperature: 0,
    });
    if (!result.text?.trim()) throw new Error('Respuesta vacía');
    return `respondió ${cheap.id}`;
  });

  return results;
}
