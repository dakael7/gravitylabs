import { authedCtx, json } from '../shared';
import { READ_TOOLS, type ToolContext } from '@/app/admin/lib/ai-tools';
import { NEEDS_TOTP } from '@/app/admin/lib/ai-tools';

// GET /api/asistente/resumen — dashboard móvil: resumen del panel +
// alertas de cobranza (datos sensibles siempre enmascarados aquí).
export async function GET(req: Request) {
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;

  const toolCtx: ToolContext = { supabase: ctx.supabase, operator: ctx.operator, elevated: false };
  const strip = (r: unknown) => {
    if (r && typeof r === 'object') {
      const copy = { ...(r as Record<string, unknown>) };
      delete copy[NEEDS_TOTP];
      return copy;
    }
    return r;
  };

  const [resumen, alertas] = await Promise.all([
    READ_TOOLS.resumen_general({}, toolCtx).catch((e) => ({ error: String(e) })),
    READ_TOOLS.alertas_cobranza({}, toolCtx).catch((e) => ({ error: String(e) })),
  ]);

  return json({ resumen: strip(resumen), alertas: strip(alertas) });
}
