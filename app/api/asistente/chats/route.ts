import { authedCtx, json } from '../shared';

// GET /api/asistente/chats — conversaciones de Entropy del operador
// (acepta cookies del panel o Bearer token de la app móvil).
export async function GET(req: Request) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;

  const { data: chats, error } = await ctx.supabase
    .from('entrophy_chats')
    .select('id, title, updated_at')
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) return json({ error: error.message }, 500);
  if (!chats?.length) return json({ chats: [] });

  const ids = chats.map((c) => c.id);
  const { data: msgs } = await ctx.supabase
    .from('entrophy_messages')
    .select('chat_id, text, created_at')
    .in('chat_id', ids)
    .order('created_at', { ascending: false })
    .limit(200);
  const lastByChat = new Map<string, string>();
  for (const m of msgs ?? []) {
    if (!lastByChat.has(m.chat_id)) lastByChat.set(m.chat_id, m.text);
  }

  return json({
    chats: chats.map((c) => ({
      id: c.id,
      title: c.title,
      updated_at: c.updated_at,
      preview: lastByChat.get(c.id)?.slice(0, 80) ?? null,
    })),
  });
}
