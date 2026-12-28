import { availableModels } from '@/app/admin/lib/ai-client';
import { authedCtx, json } from '../shared';

// GET /api/asistente/models
// Devuelve los modelos de IA configurados y disponibles (los que tienen
// API key en el servidor), para que clientes (web, Flutter, IDE) puedan
// mostrar un selector o informar qué modelo respondió.
export async function GET(req: Request) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;
  const models = availableModels().map((m) => ({
    id: m.id,
    label: m.label,
    tier: m.tier,
    cost: m.cost,
  }));
  return json({ models });
}
