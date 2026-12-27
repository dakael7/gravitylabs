import { authedCtx, json } from '../../shared';

type Ctx = { params: Promise<{ id: string }> };

// GET /api/asistente/chats/[id] — mensajes de una conversación.
export async function GET(req: Request, { params }: Ctx) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;
  const { id } = await params;

  const [{ data: chat, error: cErr }, { data: msgs, error: mErr }] = await Promise.all([
    ctx.supabase.from('entrophy_chats').select('id, title').eq('id', id).maybeSingle(),
    ctx.supabase
      .from('entrophy_messages')
      .select('role, text')
      .eq('chat_id', id)
      .order('created_at', { ascending: true })
      .limit(200),
  ]);
  if (cErr) return json({ error: cErr.message }, 500);
  if (!chat) return json({ error: 'Conversación no encontrada' }, 404);
  if (mErr) return json({ error: mErr.message }, 500);

  return json({
    chat: { id: chat.id, title: chat.title },
    messages: (msgs ?? []).map((m) => ({ role: m.role, text: m.text })),
  });
}

// PATCH /api/asistente/chats/[id] — renombrar { title }.
export async function PATCH(req: Request, { params }: Ctx) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const title = String(body?.title ?? '').trim().slice(0, 80);
  if (!title) return json({ error: 'Título vacío' }, 400);

  const { error } = await ctx.supabase
    .from('entrophy_chats')
    .update({ title, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
}

// DELETE /api/asistente/chats/[id] — eliminar conversación.
export async function DELETE(req: Request, { params }: Ctx) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;
  const { id } = await params;

  const { error } = await ctx.supabase.from('entrophy_chats').delete().eq('id', id);
  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
}
