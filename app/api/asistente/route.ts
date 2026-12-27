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
import { ROLE_LABELS } from '@/app/admin/lib';
import { NEEDS_TOTP } from '@/app/admin/lib/ai-tools';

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
- Tienes MEMORIA persistente del operador (se inyecta al final de este prompt): úsala como contexto y no vuelvas a preguntar lo que ya sabes. Cuando el usuario comparta un dato duradero que quieras recordar (preferencias, contexto de trabajo, alias, decisiones, datos de clientes frecuentes), guárdalo con la herramienta guardar_memoria.
- DATOS SENSIBLES: las claves de licencia completas (VLVT-...), RIF, emails, teléfonos e IDs de dispositivo se devuelven ENMASCARADOS si la sesión no está verificada con TOTP. Si el usuario quiere verlos completos, dile que confirme la verificación TOTP que aparecerá en el chat; una vez verificado, vuelve a pedir los datos y los recibirá completos.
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

  // Sesión elevada (TOTP/AAL2): habilita datos sensibles en las herramientas.
  const { data: aal } = await ctx.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const elevated = aal?.currentLevel === 'aal2';
  const toolCtx: ToolContext = { supabase: ctx.supabase, operator: ctx.operator, elevated };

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
  // body: { chat_id?: string, text: string }
  // El historial vive en entrophy_messages (por operador, vía RLS).
  const chatIdIn = body.chat_id ? String(body.chat_id) : null;
  const text = String(body.text ?? body.message ?? '').trim();
  if (!text) return json({ error: 'Mensaje vacío' }, 400);

  // Resolver o crear la conversación
  let chatId = chatIdIn;
  if (chatId) {
    const { data: chat } = await ctx.supabase
      .from('entrophy_chats')
      .select('id')
      .eq('id', chatId)
      .eq('operator_id', ctx.operator.id)
      .maybeSingle();
    if (!chat) return json({ error: 'Conversación no encontrada' }, 404);
  } else {
    const { data: chat, error } = await ctx.supabase
      .from('entrophy_chats')
      .insert({ operator_id: ctx.operator.id, title: text.slice(0, 60) })
      .select('id')
      .single();
    if (error) return json({ error: 'No se pudo crear la conversación' }, 500);
    chatId = chat.id;
  }

  // Historial reciente → contents de Gemini
  const { data: history } = await ctx.supabase
    .from('entrophy_messages')
    .select('role, text')
    .eq('chat_id', chatId)
    .order('created_at', { ascending: true })
    .limit(40);
  const contents: Content[] = (history ?? []).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));
  contents.push({ role: 'user', parts: [{ text }] });

  // Persistir el mensaje del usuario
  await ctx.supabase.from('entrophy_messages').insert({
    chat_id: chatId,
    role: 'user',
    text,
  });

  // Memoria del operador + identidad para el system prompt
  const { data: memories } = await ctx.supabase
    .from('ai_memories')
    .select('key, value')
    .eq('operator_id', ctx.operator.id)
    .order('updated_at', { ascending: false })
    .limit(40);
  const opName =
    [ctx.operator.first_name, ctx.operator.last_name].filter(Boolean).join(' ') ||
    ctx.operator.full_name ||
    ctx.operator.email;
  const roleLabel = ROLE_LABELS[ctx.operator.role] ?? ctx.operator.role;
  const identity = `\n\nContexto del operador: te está hablando ${opName} <${ctx.operator.email}>, rol "${roleLabel}"${ctx.operator.job_title ? `, cargo "${ctx.operator.job_title}"` : ''}. Dirígete a esta persona por su nombre cuando sea natural.`;
  let memoryBlock = '';
  if (memories?.length) {
    const lines = memories.map((m) => `- ${m.key}: ${m.value}`).join('\n');
    memoryBlock = `\n\nMemoria que has guardado de este operador (contexto previo, no vuelvas a preguntar):\n${lines.slice(0, 3000)}`;
  }
  const systemInstruction = SYSTEM_PROMPT + identity + memoryBlock;

  const ai = new GoogleGenAI({ apiKey });

  const pendingActions: { name: string; args: Record<string, unknown>; summary: string }[] = [];
  let reply = '';

  try {
    for (let step = 0; step < 6; step++) {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents,
        config: {
          systemInstruction,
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
          // Datos sensibles enmascarados → ofrecer verificación TOTP
          const needsTotp =
            result !== null &&
            typeof result === 'object' &&
            NEEDS_TOTP in (result as Record<string, unknown>);
          if (needsTotp && result && typeof result === 'object') {
            delete (result as Record<string, unknown>)[NEEDS_TOTP];
            if (!pendingActions.some((p) => p.name === 'ver_datos_sensibles')) {
              pendingActions.push({
                name: 'ver_datos_sensibles',
                args: {},
                summary:
                  await CRITICAL_ACTIONS.ver_datos_sensibles.summary({}, toolCtx),
              });
            }
          }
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

  // Persistir respuesta del asistente y refrescar la conversación
  await ctx.supabase.from('entrophy_messages').insert({
    chat_id: chatId,
    role: 'assistant',
    text: reply || '…',
  });
  await ctx.supabase
    .from('entrophy_chats')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', chatId);

  return json({ chat_id: chatId, reply, pending_actions: pendingActions });
}
