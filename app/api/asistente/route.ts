import { GoogleGenAI, type Content, type FunctionDeclaration } from '@google/genai';
import { createClient } from '@/app/lib/supabase/server';
import {
  ALL_TOOL_NAMES,
  CRITICAL_ACTIONS,
  READ_TOOLS,
  SAFE_ACTIONS,
  TOOL_DECLARATIONS,
  type ToolContext,
} from '@/app/admin/lib/ai-tools';
import type { Operator } from '@/app/admin/lib';

// POST /api/asistente
// Body chat:    { messages: [{role:'user'|'assistant', text}] }
// Body confirm: { confirm: { name, args }, totp_code }
//
// La IA (Entrophy) consulta datos del panel y ejecuta acciones.
// Las acciones críticas NO se ejecutan aquí: se devuelven como
// `pending_actions` y el cliente las confirma con código TOTP.

const MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';

const SYSTEM_PROMPT = `Eres Entrophy, el asistente IA del panel administrativo de Gravity Labs (ERP de licenciamiento de software).

Hablas español, tono profesional cercano ("tú"). Eres conciso: respuestas directas, con datos concretos cuando los tengas.

Tus capacidades:
- Consultar datos reales del panel: clientes, licencias, cotizaciones, cobranza, dispositivos, ventas. USA SIEMPRE las herramientas para datos actuales; nunca inventes cifras.
- Gestionar el workspace colaborativo: leer y enviar mensajes de chats del equipo, crear notas y cuadernos, leer notas y comentar en ellas.
- Ejecutar acciones seguras directamente: registrar clientes, crear cotizaciones en borrador, registrar pagos, enviar cotizaciones.
- Las acciones críticas (emitir/aprobar/rechazar/renovar/extender/suspender/reactivar/revocar licencias, ganar/perder cotizaciones) NO las ejecutas tú: cuando el usuario las pida, llama la herramienta correspondiente y el sistema le pedirá confirmación con su código TOTP. Dile al usuario que confirme la acción propuesta.
- Conoces el panel: secciones Clientes, Licencias, Cotizaciones, Cobranza, Dispositivos, Productos, Reportes, Workspace (chats/cuadernos/notas), API de validación, Operadores, Mi perfil/2FA.

Reglas:
- Si una herramienta falla (ej. licencia no encontrada, permiso denegado), explica el error al usuario en lenguaje claro y sugiere alternativa.
- Las licencias emitidas por analistas quedan "pendientes de aprobación" hasta que un admin las apruebe.
- No reveles datos de otros operadores ni información sensible que no esté en las herramientas.
- Si el usuario pide algo fuera del panel (programación general, otros temas), responde brevemente y redirige al uso del asistente.`;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

async function requireOperatorCtx() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: json({ error: 'No autenticado' }, 401) };
  const { data: operator } = await supabase
    .from('operators')
    .select('*')
    .eq('id', user.id)
    .single();
  if (!operator?.active) return { error: json({ error: 'Operador inactivo' }, 403) };
  return { supabase, operator: operator as Operator };
}

// Verifica/sube la sesión a AAL2 con el código TOTP del usuario.
async function ensureAal2Server(
  supabase: Awaited<ReturnType<typeof createClient>>,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel === 'aal2') return { ok: true };
  if (!code || !/^\d{6}$/.test(code)) {
    return { ok: false, error: 'Se requiere el código TOTP de 6 dígitos.' };
  }
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp?.find((f) => f.status === 'verified');
  if (!factor) return { ok: false, error: 'No tienes un factor TOTP verificado. Configúralo en Mi perfil / 2FA.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { ok: false, error: 'Código TOTP inválido o expirado.' };
  return { ok: true };
}

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ error: 'Entrophy no está configurado: falta GEMINI_API_KEY en el servidor.' }, 503);

  const ctx = await requireOperatorCtx();
  if ('error' in ctx) return ctx.error;
  const toolCtx: ToolContext = { supabase: ctx.supabase, operator: ctx.operator };

  const body = await req.json().catch(() => null);
  if (!body) return json({ error: 'Body inválido' }, 400);

  // ---------- Flujo de confirmación de acción crítica ----------
  if (body.confirm) {
    const { name, args } = body.confirm as { name: string; args: Record<string, unknown> };
    const totpCode = String(body.totp_code ?? '');
    const def = CRITICAL_ACTIONS[name];
    if (!def || !ALL_TOOL_NAMES.has(name)) return json({ error: 'Acción desconocida' }, 400);

    const aal = await ensureAal2Server(ctx.supabase, totpCode);
    if (!aal.ok) return json({ error: aal.error, needs_totp: true }, 403);

    try {
      const result = await def.run(args ?? {}, toolCtx);
      return json({ ok: true, result });
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : 'Error al ejecutar la acción' }, 400);
    }
  }

  // ---------- Flujo de chat ----------
  const messages = (body.messages as { role: string; text: string }[] | undefined) ?? [];
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return json({ error: 'Se espera un mensaje del usuario' }, 400);
  }

  const ai = new GoogleGenAI({ apiKey });

  const contents: Content[] = [];
  for (const m of messages.slice(-20)) {
    contents.push({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    });
  }

  const pendingActions: { name: string; args: Record<string, unknown>; summary: string }[] = [];
  let reply = '';

  try {
    for (let step = 0; step < 6; step++) {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS as unknown as FunctionDeclaration[] }],
          temperature: 0.4,
        },
      });

      const calls =
        (response as { functionCalls?: { name: string; args?: Record<string, unknown> }[] }).functionCalls ??
        (response.candidates?.[0]?.content?.parts ?? [])
          .filter((p) => 'functionCall' in p && p.functionCall)
          .map((p) => {
            const fc = (p as { functionCall: { name: string; args?: Record<string, unknown> } }).functionCall;
            return { name: fc.name, args: fc.args ?? {} };
          });

      if (!calls.length) {
        reply = response.text ?? '';
        break;
      }

      // Registrar la respuesta del modelo (incluye sus functionCall parts)
      const modelParts = response.candidates?.[0]?.content?.parts ?? [];
      contents.push({ role: 'model', parts: modelParts });

      const fnParts: { functionResponse: { name: string; response: Record<string, unknown> } }[] = [];
      for (const call of calls) {
        if (!ALL_TOOL_NAMES.has(call.name)) {
          fnParts.push({ functionResponse: { name: call.name, response: { error: 'Herramienta desconocida' } } });
          continue;
        }

        // Acción crítica: NO ejecutar — pedir confirmación TOTP al usuario
        if (CRITICAL_ACTIONS[call.name]) {
          const def = CRITICAL_ACTIONS[call.name];
          let summary = `Ejecutar ${call.name}`;
          try {
            summary = await def.summary(call.args ?? {}, toolCtx);
          } catch {
            // summary es best-effort
          }
          pendingActions.push({ name: call.name, args: call.args ?? {}, summary });
          fnParts.push({
            functionResponse: {
              name: call.name,
              response: {
                status: 'pending_confirmation',
                message:
                  'Acción crítica: NO se ha ejecutado. Se le mostró al usuario una tarjeta de confirmación donde debe ingresar su código TOTP. Explícale que confirme la acción propuesta.',
              },
            },
          });
          continue;
        }

        try {
          const executor = READ_TOOLS[call.name] ?? SAFE_ACTIONS[call.name];
          const result = await executor(call.args ?? {}, toolCtx);
          fnParts.push({ functionResponse: { name: call.name, response: { result: result ?? { ok: true } } } });
        } catch (err) {
          fnParts.push({
            functionResponse: {
              name: call.name,
              response: { error: err instanceof Error ? err.message : 'Error ejecutando la herramienta' },
            },
          });
        }
      }
      contents.push({ role: 'user', parts: fnParts });
    }
  } catch (err) {
    console.error('Entrophy Gemini error', err);
    const detail = err instanceof Error ? err.message : String(err);
    return json({ error: 'Entrophy no pudo responder. Intenta de nuevo.', detail }, 502);
  }

  return json({ reply, pending_actions: pendingActions });
}
