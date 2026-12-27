import { createClient } from '@/app/lib/supabase/server';
import { createClient as createSupabaseJs } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from '@/app/lib/supabase/env';
import type { Operator } from '@/app/admin/lib';

// Auth compartida para /api/asistente: acepta sesión por cookies
// (panel web) o `Authorization: Bearer <supabase_access_token>`
// (app móvil Entrophy Flutter). En ambos casos corre con los
// permisos/RLS del operador.

export function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export async function authedCtx(req: Request) {
  const auth = req.headers.get('authorization');
  let supabase: SupabaseClient;
  let userId: string;

  if (auth?.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    const { url, anonKey } = getSupabaseEnv();
    supabase = createSupabaseJs(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return { error: json({ error: 'Token inválido o expirado' }, 401) };
    userId = data.user.id;
  } else {
    supabase = (await createClient()) as unknown as SupabaseClient;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: json({ error: 'No autenticado' }, 401) };
    userId = user.id;
  }

  const { data: operator } = await supabase
    .from('operators')
    .select('*')
    .eq('id', userId)
    .single();
  if (!operator?.active) return { error: json({ error: 'Operador inactivo' }, 403) };
  return { supabase, operator: operator as Operator };
}
