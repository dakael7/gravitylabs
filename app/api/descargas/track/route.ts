import { createClient } from '@/app/lib/supabase/server';

// POST /api/descargas/track — registra un click de descarga público.
// Body: { app: string (slug), release?: string, platform?: string }
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as {
      app?: string;
      release?: string;
      platform?: string;
    } | null;
    const app = body?.app?.trim();
    if (!app || app.length > 120) {
      return Response.json({ error: 'app requerido' }, { status: 400 });
    }
    const supabase = await createClient();
    await supabase.from('download_events').insert({
      app_slug: app,
      release_key: body?.release?.slice(0, 120) ?? null,
      platform: body?.platform?.slice(0, 40) ?? null,
    });
    return Response.json({ ok: true });
  } catch {
    // El tracking nunca debe romper la experiencia de descarga.
    return Response.json({ ok: false }, { status: 200 });
  }
}
