import { requireOperator } from '@/app/admin/actions';
import { createClient } from '@/app/lib/supabase/server';

// POST /api/debug-log — beacon para logs desde el navegador.
// Body: { source, level, message, meta? }
export async function POST(req: Request) {
  let operatorId: string;
  try {
    const { operator } = await requireOperator();
    operatorId = operator.id;
  } catch {
    return Response.json({ error: 'No autorizado' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body.message !== 'string') {
    return Response.json({ error: 'Body inválido' }, { status: 400 });
  }
  const level = ['debug', 'info', 'warn', 'error'].includes(body.level)
    ? body.level
    : 'info';
  const metaStr = body.meta ? JSON.stringify(body.meta).slice(0, 4000) : null;

  const supabase = await createClient();
  const { error } = await supabase.from('debug_logs').insert({
    operator_id: operatorId,
    source: String(body.source ?? 'cliente').slice(0, 60),
    level,
    message: body.message.slice(0, 2000),
    meta: metaStr ? JSON.parse(metaStr) : null,
  });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}
