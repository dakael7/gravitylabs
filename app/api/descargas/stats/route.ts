import { createClient } from '@/app/lib/supabase/server';

// GET /api/descargas/stats — conteos de descargas por app (público).
// Devuelve { total, byApp: { slug: count }, recent24h }.
export async function GET() {
  try {
    const supabase = await createClient();
    const since24 = new Date(Date.now() - 864e5).toISOString();
    const [{ data: events }, { count: recent24h }] = await Promise.all([
      supabase.from('download_events').select('app_slug'),
      supabase
        .from('download_events')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', since24),
    ]);
    const byApp: Record<string, number> = {};
    for (const e of events ?? []) {
      byApp[e.app_slug] = (byApp[e.app_slug] ?? 0) + 1;
    }
    return Response.json({
      total: (events ?? []).length,
      byApp,
      recent24h: recent24h ?? 0,
    });
  } catch {
    return Response.json({ total: 0, byApp: {}, recent24h: 0 });
  }
}
