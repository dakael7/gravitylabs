'use server';

import { list } from '@vercel/blob';
import { requireAdmin } from '../actions';
import { availableModels, cheapestModel, chatComplete } from '../lib/ai-client';
import { createClient } from '@/app/lib/supabase/server';

// ---------------------------------------------------------------
// PANEL DE DEBUG — módulos de prueba y visor de logs (solo admin)
// ---------------------------------------------------------------

export interface CheckResult {
  ok: boolean;
  detail?: string;
  ms: number;
}

export interface DebugLogRow {
  id: string;
  created_at: string;
  operator_id: string | null;
  source: string;
  level: string;
  message: string;
  meta: Record<string, unknown> | null;
}

async function timed(fn: () => Promise<{ ok: boolean; detail?: string }>) {
  const t0 = Date.now();
  try {
    const r = await fn();
    return { ...r, ms: Date.now() - t0 };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      ms: Date.now() - t0,
    };
  }
}

export async function runDebugCheck(id: string): Promise<CheckResult> {
  await requireAdmin();
  const supabase = await createClient();

  switch (id) {
    case 'supabase_ping':
      return timed(async () => {
        const { count, error } = await supabase
          .from('operators')
          .select('id', { count: 'exact', head: true });
        if (error) throw new Error(error.message);
        return { ok: true, detail: `${count ?? 0} operadores` };
      });

    case 'descargas_catalog':
      return timed(async () => {
        const [s, a, r] = await Promise.all([
          supabase.from('download_suites').select('id', { count: 'exact', head: true }),
          supabase.from('download_apps').select('id', { count: 'exact', head: true }),
          supabase.from('download_releases').select('id', { count: 'exact', head: true }),
        ]);
        const err = s.error ?? a.error ?? r.error;
        if (err) throw new Error(err.message);
        return {
          ok: true,
          detail: `${s.count ?? 0} suites · ${a.count ?? 0} apps · ${r.count ?? 0} releases`,
        };
      });

    case 'debug_logs_table':
      return timed(async () => {
        const { count, error } = await supabase
          .from('debug_logs')
          .select('id', { count: 'exact', head: true });
        if (error) throw new Error(error.message);
        return { ok: true, detail: `${count ?? 0} eventos registrados` };
      });

    case 'auth_session':
      return timed(async () => {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Sin sesión');
        const { data: op } = await supabase
          .from('operators')
          .select('role, active')
          .eq('id', user.id)
          .single();
        return {
          ok: true,
          detail: `${user.email} · rol ${op?.role ?? '?'} · ${op?.active ? 'activo' : 'INACTIVO'}`,
        };
      });

    case 'vercel_blob': {
      const hasToken = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
      if (!hasToken) {
        return { ok: false, detail: 'BLOB_READ_WRITE_TOKEN no está definida', ms: 0 };
      }
      const prefix = process.env.BLOB_READ_WRITE_TOKEN!.slice(0, 15);
      return timed(async () => {
        const res = await list({ limit: 1 });
        return {
          ok: true,
          detail: `Token ${prefix}… · ${res.blobs.length} blob(s) en muestra`,
        };
      });
    }

    case 'entrophy_models':
      return timed(async () => {
        const models = availableModels();
        const cheap = cheapestModel();
        if (!models.length) throw new Error('No hay modelos configurados');
        return {
          ok: true,
          detail: `${models.length} modelos disponibles · más barato: ${cheap?.id ?? '?'}`,
        };
      });

    case 'entrophy_ping':
      return timed(async () => {
        const cheap = cheapestModel();
        if (!cheap) throw new Error('Sin modelo disponible');
        const { result } = await chatComplete(
          [cheap],
          {
            system: 'Responde solo: ok',
            messages: [{ role: 'user', text: 'ping' }],
            tools: [],
            temperature: 0,
          },
        );
        return { ok: Boolean(result.text?.trim()), detail: `Respuesta de ${cheap.id}` };
      });

    default:
      return { ok: false, detail: 'Módulo desconocido', ms: 0 };
  }
}

export async function getDebugLogs(limit = 150): Promise<DebugLogRow[]> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('debug_logs')
    .select('id, created_at, operator_id, source, level, message, meta')
    .order('created_at', { ascending: false })
    .limit(Math.min(limit, 500));
  if (error) throw new Error(error.message);
  return (data ?? []) as DebugLogRow[];
}
