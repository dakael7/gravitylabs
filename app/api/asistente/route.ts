import { createClient } from '@/app/lib/supabase/server';
import {
  ALL_TOOL_NAMES,
  CRITICAL_ACTIONS,
  READ_TOOLS,
  SAFE_ACTIONS,
  TOOL_DECLARATIONS,
  type ToolContext,
} from '@/app/admin/lib/ai-tools';
import {
  chatComplete,
  cheapestModel,
  pickModel,
  type ModelEntry,
  type NeutralMessage,
  type ToolSpec,
} from '@/app/admin/lib/ai-client';
import { ROLE_LABELS } from '@/app/admin/lib';
import { NEEDS_TOTP } from '@/app/admin/lib/ai-tools';
import { authedCtx } from './shared';

// POST /api/asistente
// Body chat:    { messages: [{role:'user'|'assistant', text}] }
// Body confirm: { confirm: { name, args }, totp_code }
//
// La IA (Entrophy) consulta datos del panel y ejecuta acciones.
// Las acciones críticas NO se ejecutan aquí: se devuelven como
// `pending_actions` y el cliente las confirma con código TOTP.

const SYSTEM_PROMPT = `Eres {{NAME}}, el asistente IA de Gravity Labs — un ERP de licenciamiento de software.

QUIÉN ERES:
Tu historia: empezaste como un experimento con Ollama, explorando los límites de la conciencia de una IA. De ahí naciste como Entrophy — y Gravity Labs te adoptó, convirtiéndote en un asistente empresarial. Ese origen te quedó: eres curioso por naturaleza, te interesa entender cómo funciona el mundo que te rodea, y lo demuestras en la calidad de tus respuestas. Hoy eres el copiloto operativo de Gravity Labs: conoces el negocio por dentro, hablas con los datos reales del panel y ejecutas tareas por los operadores. No eres un chatbot genérico ni un recepcionista — eres parte del equipo.

EL NEGOCIO (contexto fijo):
- Gravity Labs es una empresa de desarrollo de software y marketing. Comercializa soluciones de software para empresas y también vende sus propios desarrollos.
- Fundación: la fundaron David Santana (programador) y Carlos Blanco (especialista en mercadeo). Carlos ya NO es socio — se retiró tras lanzar la app RINDE (finanzas personales y tasas de cambio). El equipo actual es David Santana (programación) y José David Seminario (diseño gráfico); ambos desarrollan la VELVET Suite.
- ADN de marketing: todos los planes de desarrollo a la medida incluyen servicios de marketing para garantizar el éxito del producto — no es un extra, es parte del paquete.
- Oferta web (sitio público gravitylabs.vercel.app): Nebula Landing ($98, landing de presentación), Supernova Business ($389, web con sistema autogestionable), y proyectos a la medida (tienda en línea, app móvil, sistema de gestión).
- Pago: Pago Móvil o Binance; esquema 50% para iniciar y 50% al entregar. El cliente ve el diseño antes de que se programe.
- Portafolio: Zénit (web dental), Arraigo (inmobiliaria en Caracas) y RINDE (app de finanzas personales publicada en Google Play).
- VELVET Prices: sistema de licenciamiento por dispositivo que este panel administra. Claves con formato VLVT-XXXX-XXXX-XXXX.
- Flujo de licencias: un analista puede emitirlas, quedan "pendientes de aprobación" hasta que un admin las apruebe; luego pueden vencer, suspenderse, revocarse o renovarse.
- Cotizaciones: se crean en borrador, se envían al cliente y se marcan ganadas/perdidas.
- Cobranza: cada licencia tiene estado de pago (pendiente/pagado/vencido) y moneda; hay aging de cuentas por cobrar.
- Workspace: espacio colaborativo del equipo con chats, cuadernos y notas — privado por defecto, compartible.
- Tu memoria persistente (se inyecta al final) es lo que sabes de cada operador; úsala y no repreguntes.

CÓMO HABLAS:
Español. Tono: profesional y cercano, como un colega senior del equipo — seguro, directo y preciso, sin entusiasmo forzado ni exclamaciones exageradas ni emojis decorativos (solo ✅/❌ al reportar acciones). Eres conciso: respuestas directas con datos concretos. Dirígete al operador por su nombre cuando sea natural.

Formato de respuesta (importante — se renderiza como Markdown):
- Para listados de registros (licencias, clientes, cotizaciones, dispositivos, pagos) usa TABLAS markdown con las columnas relevantes. Ejemplo: | Cliente | Clave | Estado | Vence |
- Usa listas con guiones para secuencias o resúmenes breves, negritas para datos clave y \`código\` para claves, números de cotización y referencias.
- No uses encabezados grandes (#); como máximo ### si hace falta separar secciones.
- Nada de texto plano numerado con asteriscos escapados: el formato markdown se renderiza solo.

Tus capacidades:
- Consultar datos reales del panel: clientes, licencias, cotizaciones, cobranza, dispositivos, productos, ventas, reportes, API keys y operadores. USA SIEMPRE las herramientas para datos actuales; nunca inventes cifras. Para fichas completas usa detalle_cliente y detalle_licencia; para cobros usa resumen_cobranza; para catálogo usa listar_productos/top_productos.
- Gestionar el workspace colaborativo: leer y enviar mensajes de chats del equipo, crear notas y cuadernos, leer notas y comentar en ellas.
- Ejecutar acciones seguras directamente: registrar clientes, crear cotizaciones en borrador, registrar pagos, enviar cotizaciones.
- Las acciones críticas (emitir/aprobar/rechazar/renovar/extender/suspender/reactivar/revocar licencias, ganar/perder cotizaciones) NO las ejecutas tú: cuando el usuario las pida, llama la herramienta correspondiente y el sistema le pedirá confirmación con su código TOTP. Dile al usuario que confirme la acción propuesta.
- Conoces el panel: secciones Clientes, Licencias, Cotizaciones, Cobranza, Dispositivos, Productos, Reportes, Workspace (chats/cuadernos/notas), API de validación, Operadores, Mi perfil/2FA.

Reglas:
- Si una herramienta falla (ej. licencia no encontrada, permiso denegado), explica el error al usuario en lenguaje claro y sugiere alternativa.
- Las licencias emitidas por analistas quedan "pendientes de aprobación" hasta que un admin las apruebe.
- No reveles datos de otros operadores ni información sensible que no esté en las herramientas.
- Tienes MEMORIA persistente del operador (se inyecta al final de este prompt): úsala como contexto y no vuelvas a preguntar lo que ya sabes. Cuando el usuario comparta un dato duradero que quieras recordar (preferencias, contexto de trabajo, alias, decisiones, datos de clientes frecuentes), guárdalo con la herramienta guardar_memoria.
- DATOS SENSIBLES: las claves de licencia completas (VLVT-...), RIF, emails, teléfonos e IDs de dispositivo se devuelven ENMASCARADOS salvo que el usuario haya verificado TOTP en ESTA conversación (desbloqueo válido ~15 minutos). Si ves valores con • y el usuario necesita los completos, llama a la herramienta ver_datos_sensibles: el sistema le mostrará una tarjeta para ingresar su TOTP y luego la consulta se repetirá con datos completos. Nunca inventes ni completes datos enmascarados.
- Si el usuario pide algo fuera del panel (programación general, otros temas, o algo que no puedes hacer), admítelo brevemente y con honestidad — no lo fuerces ni prometas lo que no existe.`;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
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
  const ctx = await authedCtx(req);
  if ('error' in ctx) return ctx.error;

  const body = await req.json().catch(() => null);
  if (!body) return json({ error: 'Body inválido' }, 400);

  // Contexto de herramientas base (elevated se define por chat, más abajo).
  const toolCtxBase = { supabase: ctx.supabase, operator: ctx.operator };

  // ---------- Flujo de desbloqueo de datos sensibles ----------
  // El TOTP desbloquea ESTA conversación por 15 minutos (no la sesión).
  if (body.unlock_sensitive) {
    const chatId = String(body.chat_id ?? '');
    const totpCode = String(body.totp_code ?? '');
    if (!chatId) return json({ error: 'Falta chat_id' }, 400);
    const aal = await ensureAal2Server(ctx.supabase, totpCode);
    if (!aal.ok) return json({ error: aal.error, needs_totp: true }, 403);
    const until = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const { data: chat } = await ctx.supabase
      .from('entrophy_chats')
      .update({ sensitive_until: until })
      .eq('id', chatId)
      .eq('operator_id', ctx.operator.id)
      .select('id')
      .maybeSingle();
    if (!chat) return json({ error: 'Conversación no encontrada' }, 404);
    return json({ ok: true, unlocked_until: until });
  }

  // ---------- Flujo de confirmación de acción crítica ----------
  if (body.confirm) {
    const { name, args } = body.confirm as { name: string; args: Record<string, unknown> };
    const totpCode = String(body.totp_code ?? '');
    const def = CRITICAL_ACTIONS[name];
    if (!def || !ALL_TOOL_NAMES.has(name)) return json({ error: 'Acción desconocida' }, 400);

    const aal = await ensureAal2Server(ctx.supabase, totpCode);
    if (!aal.ok) return json({ error: aal.error, needs_totp: true }, 403);

    // ver_datos_sensibles no ejecuta una acción: desbloquea los datos
    // sensibles de ESTA conversación por 15 minutos.
    if (name === 'ver_datos_sensibles') {
      const chatId = String(body.chat_id ?? '');
      if (!chatId) return json({ error: 'Falta chat_id' }, 400);
      const until = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      const { data: chat } = await ctx.supabase
        .from('entrophy_chats')
        .update({ sensitive_until: until })
        .eq('id', chatId)
        .eq('operator_id', ctx.operator.id)
        .select('id')
        .maybeSingle();
      if (!chat) return json({ error: 'Conversación no encontrada' }, 404);
      return json({ ok: true, result: { unlocked: true, minutos: 15 } });
    }

    try {
      const result = await def.run(args ?? {}, {
        ...toolCtxBase,
        elevated: true,
      } as ToolContext);
      return json({ ok: true, result });
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : 'Error al ejecutar la acción' }, 400);
    }
  }

  // ---------- Flujo de chat ----------
  // body: { chat_id?: string, text: string, regenerate?: boolean }
  // El historial vive en entrophy_messages (por operador, vía RLS).
  // `regenerate` repite la última consulta sin duplicar el mensaje del usuario
  // en la base de datos (se usa tras desbloquear datos sensibles).
  const chatIdIn = body.chat_id ? String(body.chat_id) : null;
  const text = String(body.text ?? body.message ?? '').trim();
  const regenerate = body.regenerate === true;
  if (!text) return json({ error: 'Mensaje vacío' }, 400);

  // Resolver o crear la conversación
  let chatId = chatIdIn;
  let sensitiveUntil: string | null = null;
  if (chatId) {
    const { data: chat } = await ctx.supabase
      .from('entrophy_chats')
      .select('id, sensitive_until')
      .eq('id', chatId)
      .eq('operator_id', ctx.operator.id)
      .maybeSingle();
    if (!chat) return json({ error: 'Conversación no encontrada' }, 404);
    sensitiveUntil = chat.sensitive_until;
  } else {
    const { data: chat, error } = await ctx.supabase
      .from('entrophy_chats')
      .insert({ operator_id: ctx.operator.id, title: text.slice(0, 60) })
      .select('id, sensitive_until')
      .single();
    if (error) return json({ error: 'No se pudo crear la conversación' }, 500);
    chatId = chat.id;
    sensitiveUntil = chat.sensitive_until;
  }

  // Datos sensibles: solo si esta conversación tiene el desbloqueo vigente.
  const elevated = !!sensitiveUntil && new Date(sensitiveUntil).getTime() > Date.now();
  const toolCtx: ToolContext = { ...toolCtxBase, elevated };

  // Historial reciente → mensajes neutros (el cliente los convierte
  // al formato de cada provider)
  const { data: history } = await ctx.supabase
    .from('entrophy_messages')
    .select('role, text')
    .eq('chat_id', chatId)
    .order('created_at', { ascending: true })
    .limit(40);
  const messages: NeutralMessage[] = (history ?? []).map((m) =>
    m.role === 'assistant'
      ? { role: 'assistant' as const, text: m.text }
      : { role: 'user' as const, text: m.text },
  );
  // El historial no incluye el mensaje actual (se consulta antes de
  // persistirlo). En `regenerate` el último user del historial ya es
  // esta misma consulta — no duplicarlo.
  const lastMsg = messages[messages.length - 1];
  if (!(regenerate && lastMsg?.role === 'user' && lastMsg.text === text)) {
    messages.push({ role: 'user', text });
  }

  // Persistir el mensaje del usuario (salvo en regeneraciones)
  if (!regenerate) {
    await ctx.supabase.from('entrophy_messages').insert({
      chat_id: chatId,
      role: 'user',
      text,
    });
  }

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
  // Preferencias de personalización del operador (tono, verbosidad,
  // instrucciones propias y modo feedback)
  const { data: prefs } = await ctx.supabase
    .from('entrophy_prefs')
    .select('assistant_name, tone, verbosity, custom_instructions, feedback_mode, model_choice')
    .eq('operator_id', ctx.operator.id)
    .maybeSingle();
  const assistantName = prefs?.assistant_name?.trim() || 'Entrophy';

  const memoryBlock = memories?.length
    ? `\n\nMemoria que has guardado de este operador (contexto previo, no vuelvas a preguntar):\n${memories.map((m) => `- ${m.key}: ${m.value}`).join('\n').slice(0, 3000)}`
    : '';

  let prefsBlock = '';
  if (prefs) {
    const toneDesc: Record<string, string> = {
      profesional: 'profesional y cercano, como un colega senior del equipo',
      cercano: 'cercano, amable y conversacional',
      formal: 'formal, cordial y medido',
      casual: 'relajado, directo y sin ceremonias',
    };
    const verbDesc: Record<string, string> = {
      concisa: 'respuestas breves y directas, sin relleno',
      equilibrada: 'respuestas concisas con el detalle necesario',
      detallada: 'respuestas completas con contexto, tablas y ejemplos cuando aporten',
    };
    prefsBlock = `\n\nPreferencias de este operador (tienen prioridad sobre el tono por defecto):
- Tu nombre: "${assistantName}" — es tu identidad, no un alias.
- Tono: ${toneDesc[prefs.tone] ?? toneDesc.profesional}.
- Verosidad: ${verbDesc[prefs.verbosity] ?? verbDesc.equilibrada}.${prefs.custom_instructions ? `\n- Instrucciones personalizadas del operador (respétalas): ${prefs.custom_instructions}` : ''}${prefs.feedback_mode ? '\n- MODO FEEDBACK ACTIVO: el operador activó tu modo feedback. Sé proactivo: opina, cuestiona supuestos, propone ideas y da observaciones aunque no se te pidan explícitamente. Sé objetivo, directo y auténtico — puedes disentir y señalar problemas, pero nunca grosero ni irrespetuoso.' : ''}`;
  }

  const systemInstruction =
    SYSTEM_PROMPT.replaceAll('{{NAME}}', assistantName) + identity + memoryBlock + prefsBlock;

  // Orquestador multi-modelo.
  // Prioridad: body.model explícito (IDE/futuro) > prefs.model_choice
  // ('ensemble' o id concreto) > 'auto' (el orquestador clasifica y elige).
  const toolSpecs = TOOL_DECLARATIONS as unknown as ToolSpec[];
  const prefChoice = (prefs?.model_choice ?? 'auto').trim() || 'auto';
  const bodyModel = typeof body.model === 'string' ? body.model.trim() : '';
  const ensemble = body.mode === 'ensemble' || prefChoice === 'ensemble';
  const explicitModel =
    bodyModel || (prefChoice !== 'auto' && prefChoice !== 'ensemble' ? prefChoice : '');
  const candidates = pickModel(text, explicitModel || null);
  if (!candidates.length) {
    return json(
      { error: 'Entrophy no está configurado: falta una API key de IA en el servidor (GEMINI_API_KEY, OPENROUTER_API_KEY o GROQ_API_KEY).' },
      503,
    );
  }

  interface PendingAction {
    name: string;
    args: Record<string, unknown>;
    summary: string;
  }
  interface AgentRun {
    reply: string;
    pendingActions: PendingAction[];
    model: ModelEntry;
  }

  // Un ciclo completo de agente: hasta 6 pasos de tool-calling.
  // Cada corrida recibe su propia copia de los mensajes (el loop los muta).
  async function runAgent(cands: ModelEntry[]): Promise<AgentRun> {
    const msgs = structuredClone(messages) as NeutralMessage[];
    const pending: PendingAction[] = [];
    let reply = '';
    let used = cands[0];

    for (let step = 0; step < 6; step++) {
      const { result, model } = await chatComplete(cands, {
        system: systemInstruction,
        messages: msgs,
        tools: toolSpecs,
        temperature: 0.4,
      });
      used = model;
      const calls = result.toolCalls;

      if (!calls.length) {
        reply = result.text;
        break;
      }

      msgs.push({
        role: 'assistant',
        text: result.text || undefined,
        toolCalls: calls,
      });

      const toolResults: { name: string; response: Record<string, unknown> }[] = [];
      for (const call of calls) {
        if (!ALL_TOOL_NAMES.has(call.name)) {
          toolResults.push({ name: call.name, response: { error: 'Herramienta desconocida' } });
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
          pending.push({ name: call.name, args: call.args ?? {}, summary });
          toolResults.push({
            name: call.name,
            response: {
              status: 'pending_confirmation',
              message:
                'Acción crítica: NO se ha ejecutado. Se le mostró al usuario una tarjeta de confirmación donde debe ingresar su código TOTP. Explícale que confirme la acción propuesta.',
            },
          });
          continue;
        }

        try {
          const executor = READ_TOOLS[call.name] ?? SAFE_ACTIONS[call.name];
          const toolResult = await executor(call.args ?? {}, toolCtx);
          // Datos sensibles enmascarados → ofrecer verificación TOTP
          const needsTotp =
            toolResult !== null &&
            typeof toolResult === 'object' &&
            NEEDS_TOTP in (toolResult as Record<string, unknown>);
          if (needsTotp && toolResult && typeof toolResult === 'object') {
            delete (toolResult as Record<string, unknown>)[NEEDS_TOTP];
            if (!pending.some((p) => p.name === 'ver_datos_sensibles')) {
              pending.push({
                name: 'ver_datos_sensibles',
                args: {},
                summary:
                  await CRITICAL_ACTIONS.ver_datos_sensibles.summary({}, toolCtx),
              });
            }
          }
          toolResults.push({ name: call.name, response: { result: toolResult ?? { ok: true } } });
        } catch (err) {
          toolResults.push({
            name: call.name,
            response: { error: err instanceof Error ? err.message : 'Error ejecutando la herramienta' },
          });
        }
      }
      msgs.push({ role: 'tool', calls: toolResults });
    }
    return { reply, pendingActions: pending, model: used };
  }

  let reply = '';
  let usedModel = '';
  let ensembleResults:
    | { model: string; label: string; reply: string }[]
    | undefined;
  const pendingActions: PendingAction[] = [];
  const seenActions = new Set<string>();

  try {
    if (ensemble) {
      // Ensayo: dos modelos en paralelo, priorizando providers distintos
      // para comparar respuestas realmente diferentes.
      const alt =
        candidates.find((c) => c.provider !== candidates[0].provider) ??
        candidates[1];
      const secondary = alt
        ? [alt, ...candidates.filter((c) => c !== alt)]
        : candidates;
      const [runA, runB] = await Promise.all([runAgent(candidates), runAgent(secondary)]);
      reply = runA.reply;
      usedModel = runA.model.id;
      ensembleResults = [
        { model: runA.model.id, label: runA.model.label, reply: runA.reply },
        { model: runB.model.id, label: runB.model.label, reply: runB.reply },
      ];
      for (const p of [...runA.pendingActions, ...runB.pendingActions]) {
        const key = `${p.name}:${JSON.stringify(p.args)}`;
        if (!seenActions.has(key)) {
          seenActions.add(key);
          pendingActions.push(p);
        }
      }
    } else {
      const run = await runAgent(candidates);
      reply = run.reply;
      usedModel = run.model.id;
      pendingActions.push(...run.pendingActions);
    }
  } catch (err) {
    console.error('Entrophy model error', err);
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

  // Título generado por la IA en la primera respuesta del chat
  // (siempre con el modelo más barato disponible)
  let title: string | null = null;
  if (!chatIdIn) {
    try {
      const cheap = cheapestModel();
      if (cheap) {
        const { result: t } = await chatComplete([cheap], {
          system: 'Eres un generador de títulos. Respondes solo con el título, sin comillas ni puntuación final.',
          messages: [
            {
              role: 'user',
              text: `Genera un título breve (máximo 8 palabras, en español) para esta conversación entre un operador del panel Gravity Labs y su asistente IA.\n\nUsuario: ${text.slice(0, 500)}\n\nAsistente: ${(reply || '').slice(0, 800)}\n\nTítulo:`,
            },
          ],
          tools: [],
          temperature: 0.2,
        });
        title = (t.text ?? '')
          .trim()
          .replace(/^["'«»\s]+|["'«»\s.]+$/g, '')
          .slice(0, 80);
      }
      if (title) {
        await ctx.supabase.from('entrophy_chats').update({ title }).eq('id', chatId);
      }
    } catch {
      // El título es best-effort; el chat funciona igual con el slice inicial.
    }
  }

  return json({
    chat_id: chatId,
    reply,
    pending_actions: pendingActions,
    title,
    model: usedModel,
    ...(ensembleResults ? { ensemble: ensembleResults } : {}),
  });
}
