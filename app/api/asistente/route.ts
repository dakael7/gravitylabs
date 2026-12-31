import { createClient } from '@/app/lib/supabase/server';
import {
  ADMIN_ONLY_TOOL_NAMES,
  ALL_TOOL_NAMES,
  CRITICAL_ACTIONS,
  READ_TOOLS,
  SAFE_ACTIONS,
  TOOL_DECLARATIONS,
  type ToolContext,
} from '@/app/admin/lib/ai-tools';
import {
  availableModels,
  chatComplete,
  cheapestModel,
  pickModel,
  type ModelEntry,
  type NeutralMessage,
  type ToolSpec,
} from '@/app/admin/lib/ai-client';
import { ROLE_LABELS } from '@/app/admin/lib';
import { NEEDS_TOTP } from '@/app/admin/lib/ai-tools';
import { logDebug } from '@/app/admin/lib/debugLog';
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
- SOLO PARA ADMINISTRADORES: gestionar el catálogo público de Descargas del sitio — consultar suites/apps/builds por plataforma y crear/editar apps, versiones y visibilidad (borrador/publicada/archivada). Publicar o cambiar visibilidad requiere confirmación TOTP; el resto son acciones directas. No puedes subir archivos binarios: si falta el instalador, dilo y pide que se suba desde el panel.
- SOLO PARA ADMINISTRADORES: consultar el registro de debug (logs_debug) para diagnosticar errores de subidas, integraciones y acciones; y ejecutar pruebas de integración con correr_test_debug (módulos: supabase_ping, descargas_catalog, debug_logs_table, auth_session, vercel_blob, entrophy_models, entrophy_ping).
- Ejecutar acciones seguras directamente: registrar clientes, crear cotizaciones en borrador, registrar pagos, enviar cotizaciones.
- Las acciones críticas (emitir/aprobar/rechazar/renovar/extender/suspender/reactivar/revocar licencias, ganar/perder cotizaciones, publicar apps de descargas) NO las ejecutas tú: cuando el usuario las pida, llama la herramienta correspondiente y el sistema le pedirá confirmación con su código TOTP. Dile al usuario que confirme la acción propuesta.
- Conoces el panel: secciones Clientes, Licencias, Cotizaciones, Cobranza, Dispositivos, Productos, Reportes, Workspace (chats/cuadernos/notas), Descargas (catálogo público de apps, solo admin), Debug (logs y pruebas de integración, solo admin), API de validación, Operadores, Mi perfil/2FA.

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
      await logDebug('asistente', 'info', `Acción crítica ejecutada: ${name}`, { args });
      return json({ ok: true, result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al ejecutar la acción';
      await logDebug('asistente', 'error', `Acción crítica falló: ${name} — ${message}`, { args });
      return json({ ok: false, error: message }, 400);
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
    .select('assistant_name, tone, verbosity, custom_instructions, feedback_mode, model_choice, orchestra_strategy')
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
  // Las herramientas del catálogo de descargas solo se ofrecen a admins.
  const toolSpecs = (TOOL_DECLARATIONS as unknown as ToolSpec[]).filter(
    (t) => ctx.operator.role === 'admin' || !ADMIN_ONLY_TOOL_NAMES.has(t.name),
  );
  const prefChoice = (prefs?.model_choice ?? 'auto').trim() || 'auto';
  const bodyModel = typeof body.model === 'string' ? body.model.trim() : '';
  // Orquestador: 'ensemble' = 2 modelos en paralelo, 'orchestra' = 4.
  // body.mode tiene prioridad sobre la preferencia guardada.
  const modeChoice =
    body.mode === 'ensemble' || body.mode === 'orchestra'
      ? body.mode
      : prefChoice === 'ensemble' || prefChoice === 'orchestra'
        ? prefChoice
        : 'single';
  const bodyStrategy = typeof body.strategy === 'string' ? body.strategy.trim() : '';
  const strategy =
    ['compare', 'synthesize', 'refine', 'sections', 'split'].includes(bodyStrategy)
      ? bodyStrategy
      : ((prefs?.orchestra_strategy as string | undefined) ?? 'compare');
  // Modo de ruteo: 'fast' (más barato/veloz), 'max' (más capaz) o
  // equilibrado por defecto. body.route tiene prioridad sobre la pref.
  const routeMode =
    body.route === 'fast' || body.route === 'max'
      ? body.route
      : prefChoice === 'fast' || prefChoice === 'max'
        ? prefChoice
        : null;
  const explicitModel =
    bodyModel ||
    (prefChoice !== 'auto' &&
    !['ensemble', 'orchestra', 'fast', 'max'].includes(prefChoice)
      ? prefChoice
      : '');
  // Un modelo explícito siempre gana: el orquestador no aplica.
  const modeSize = explicitModel ? 0 : modeChoice === 'orchestra' ? 4 : modeChoice === 'ensemble' ? 2 : 0;
  const candidates = pickModel(text, explicitModel || null, routeMode);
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
  // `lastUserText` reemplaza la consulta original (estrategia "split").
  async function runAgent(cands: ModelEntry[], lastUserText?: string): Promise<AgentRun> {
    const msgs = structuredClone(messages) as NeutralMessage[];
    if (lastUserText !== undefined) {
      const last = msgs[msgs.length - 1];
      if (last?.role === 'user' && last.text === text) {
        msgs[msgs.length - 1] = { role: 'user', text: lastUserText };
      } else {
        msgs.push({ role: 'user', text: lastUserText });
      }
    }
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

  // ---------- Helpers del orquestador ----------

  // Llamada simple sin tools (juez, pulido, division de secciones).
  async function plainCall(
    model: ModelEntry,
    system: string,
    prompt: string,
    temperature = 0.4,
  ): Promise<{ text: string; model: ModelEntry }> {
    const { result, model: used } = await chatComplete([model], {
      system,
      messages: [{ role: 'user', text: prompt }],
      tools: [],
      temperature,
    });
    return { text: result.text, model: used };
  }

  // Hasta `n` modelos priorizando providers distintos (peras con peras).
  function pickDiverse(cands: ModelEntry[], n: number): ModelEntry[] {
    const out: ModelEntry[] = [];
    const providers = new Set<string>();
    for (const c of cands) {
      if (out.length >= n) break;
      if (!providers.has(c.provider)) {
        out.push(c);
        providers.add(c.provider);
      }
    }
    for (const c of cands) {
      if (out.length >= n) break;
      if (!out.includes(c)) out.push(c);
    }
    return out;
  }

  // Orden de candidatos para el agente i: su modelo primero, el resto de
  // fallback — así cada agente "prefiere" un modelo distinto.
  function agentCandidates(diverse: ModelEntry[], i: number, all: ModelEntry[]): ModelEntry[] {
    const primary = diverse[i % diverse.length];
    const rest = [
      ...diverse.filter((m) => m !== primary),
      ...all.filter((m) => !diverse.includes(m)),
    ];
    return [primary, ...rest];
  }

  // Modelo más capaz disponible (tier alto, luego mayor costo).
  const strongest =
    [...availableModels()].sort((a, b) => b.tier - a.tier || b.cost - a.cost)[0] ??
    candidates[0];
  const cheapest = cheapestModel() ?? candidates[0];

  function mergePending(runs: AgentRun[]) {
    for (const p of runs.flatMap((r) => r.pendingActions)) {
      const key = `${p.name}:${JSON.stringify(p.args)}`;
      if (!seenActions.has(key)) {
        seenActions.add(key);
        pendingActions.push(p);
      }
    }
  }

  // Parser de listas de líneas (secciones / sub-preguntas generadas por IA).
  function parseLines(raw: string, max: number): string[] {
    return raw
      .split('\n')
      .map((l) =>
        l
          .trim()
          .replace(/^[-*•\d.)\s]+/, '')
          .replace(/^["'«»]+|["'«»]+$/g, '')
          .trim(),
      )
      .filter((l) => l.length > 3)
      .slice(0, max);
  }

  // ---------- Ejecución según modo/estrategia ----------
  let reply = '';
  let usedModel = '';
  let ensembleResults:
    | { model: string; label: string; reply: string }[]
    | undefined;
  const pendingActions: PendingAction[] = [];
  const seenActions = new Set<string>();
  const diverse = modeSize > 0 ? pickDiverse(candidates, modeSize) : [];

  try {
    if (modeSize === 0) {
      const run = await runAgent(candidates);
      reply = run.reply;
      usedModel = run.model.id;
      pendingActions.push(...run.pendingActions);
    } else if (strategy === 'refine') {
      // Pipeline: borrador del modelo más barato → modelo más fuerte lo pule.
      const draftRun = await runAgent(agentCandidates(diverse, 0, candidates));
      const refined = await plainCall(
        strongest,
        `Eres el editor jefe de ${assistantName}. Recibes la consulta original de un operador del panel Gravity Labs y un borrador escrito por otro modelo. Produce la versión final: corrige errores, mejora la estructura y el tono (${assistantName}: profesional y cercano), conserva el formato markdown y las tablas, y no inventes datos que el borrador no tenga. Responde solo la respuesta final.`,
        `Consulta del operador:\n${text}\n\nBorrador (${draftRun.model.label}):\n${draftRun.reply}\n\nVersión final:`,
        0.4,
      );
      reply = refined.text;
      usedModel = refined.model.id;
      ensembleResults = [
        { model: draftRun.model.id, label: `${draftRun.model.label} · borrador`, reply: draftRun.reply },
      ];
      mergePending([draftRun]);
    } else if (strategy === 'sections') {
      // Generación extensa: esquema → cada modelo escribe secciones → ensamble.
      const nSections = Math.min(8, modeSize * 2);
      const outline = await plainCall(
        cheapest,
        'Eres un editor. Divide la solicitud del operador en secciones para un documento. Responde SOLO una sección por línea con el formato "Título breve — qué debe cubrir". Sin numerar, sin viñetas, sin explicaciones.',
        `Solicitud:\n${text}\n\nDivide en exactamente ${nSections} secciones útiles para responderla extensamente.`,
        0.3,
      );
      const sections = parseLines(outline.text, nSections);
      if (sections.length < 2) {
        // Fallback: comparación simple si el esquema no sirvió
        const runs = await Promise.all(
          diverse.map((_, i) => runAgent(agentCandidates(diverse, i, candidates))),
        );
        reply = runs[0].reply;
        usedModel = runs[0].model.id;
        ensembleResults = runs.map((r) => ({ model: r.model.id, label: r.model.label, reply: r.reply }));
        mergePending(runs);
      } else {
        const titles = sections.map((s) => s.split('—')[0].split('-')[0].trim() || s);
        const sectionRuns = await Promise.all(
          sections.map(async (sec, i) => {
            const writer = diverse[i % diverse.length];
            const others = titles.filter((_, j) => j !== i).slice(0, 4).join(', ');
            const out = await plainCall(
              writer,
              `Eres ${assistantName} escribiendo la sección "${titles[i]}" de un documento para un operador de Gravity Labs. Escribe SOLO esa sección en markdown (empieza con ## ${titles[i]}), con profundidad y datos concretos del contexto. Secciones hermanas: ${others}. No repitas la pregunta ni hagas introducción general.`,
              `Solicitud completa del operador:\n${text}\n\nTu sección: ${sec}`,
              0.5,
            );
            return { writer, title: titles[i], text: out.text };
          }),
        );
        const assembled = sectionRuns.map((s) => s.text.trim()).join('\n\n');
        const polished = await plainCall(
          strongest,
          `Eres el editor jefe de ${assistantName}. Recibes secciones escritas por varios modelos para un mismo documento. Ensámblalas en un texto cohesivo: transiciones suaves, elimina repeticiones entre secciones, formato markdown limpio (## para títulos de sección). Responde solo el documento final, sin comentarios.`,
          `Solicitud original del operador:\n${text}\n\nBorrador por secciones:\n${assembled.slice(0, 24000)}\n\nDocumento final:`,
          0.3,
        );
        reply = polished.text;
        usedModel = polished.model.id;
        // Una entrada de ensemble por modelo escritor con sus secciones.
        const byModel = new Map<string, { label: string; parts: string[] }>();
        for (const s of sectionRuns) {
          const key = s.writer.id;
          const cur = byModel.get(key) ?? { label: s.writer.label, parts: [] };
          cur.parts.push(s.text.trim());
          byModel.set(key, cur);
        }
        ensembleResults = [...byModel.entries()].map(([model, v]) => ({
          model,
          label: `${v.label} · secciones`,
          reply: v.parts.join('\n\n'),
        }));
      }
    } else if (strategy === 'split') {
      // Multi-problema: divide la consulta y responde cada parte en paralelo.
      const split = await plainCall(
        cheapest,
        'Divide la solicitud del operador en sub-preguntas independientes que puedan responderse por separado. Responde SOLO una sub-pregunta por línea, sin numerar ni viñetas. Si la solicitud es una sola cosa, devuélvela tal cual.',
        `Solicitud:\n${text}\n\nDivídela en hasta ${modeSize} sub-preguntas independientes.`,
        0.2,
      );
      const subs = parseLines(split.text, modeSize);
      if (subs.length < 2) {
        const runs = await Promise.all(
          diverse.map((_, i) => runAgent(agentCandidates(diverse, i, candidates))),
        );
        reply = runs[0].reply;
        usedModel = runs[0].model.id;
        ensembleResults = runs.map((r) => ({ model: r.model.id, label: r.model.label, reply: r.reply }));
        mergePending(runs);
      } else {
        // Divide → responde cada parte en paralelo → sintetiza una
        // respuesta final unificada con el modelo más capaz.
        const runs = await Promise.all(
          subs.map((q, i) => runAgent(agentCandidates(diverse, i, candidates), q)),
        );
        mergePending(runs);
        ensembleResults = runs.map((r, i) => ({
          model: r.model.id,
          label: `${r.model.label} · ${subs[i].slice(0, 48)}`,
          reply: r.reply,
        }));
        // Compendio por partes: fallback si la síntesis falla.
        let finalReply = subs
          .map((q, i) => `**${q}**\n\n${runs[i].reply}`)
          .join('\n\n---\n\n');
        usedModel = runs[0].model.id;
        try {
          const partsText = subs
            .map((q, i) => `### ${q}\n${runs[i].reply}`)
            .join('\n\n')
            .slice(0, 28000);
          const syn = await plainCall(
            strongest,
            `Eres el editor jefe de ${assistantName}. Recibes la solicitud original de un operador del panel Gravity Labs y las respuestas parciales que varios agentes generaron para cada sub-pregunta. Sintetiza UNA respuesta final unificada y concreta: integra los hallazgos, elimina repeticiones, conserva tablas y datos exactos, formato markdown limpio y el tono de ${assistantName} (profesional y cercano). Si la solicitud exige un formato estricto (ej. responder solo JSON), respeta EXACTAMENTE ese formato sin texto extra. No menciones que hubo división ni varios modelos — responde directo como ${assistantName}.`,
            `Solicitud original del operador:\n${text}\n\nRespuestas parciales por sub-pregunta:\n${partsText}\n\nRespuesta final unificada de ${assistantName}:`,
            0.3,
          );
          if (syn.text.trim()) {
            finalReply = syn.text;
            usedModel = syn.model.id;
          }
        } catch {
          // Síntesis best-effort: se entrega el compendio por partes.
        }
        reply = finalReply;
      }
    } else {
      // compare | synthesize: N agentes en paralelo, cada uno con su modelo.
      const runs = await Promise.all(
        diverse.map((_, i) => runAgent(agentCandidates(diverse, i, candidates))),
      );
      ensembleResults = runs.map((r) => ({
        model: r.model.id,
        label: r.model.label,
        reply: r.reply,
      }));
      mergePending(runs);
      if (strategy === 'synthesize') {
        // Juez: el modelo más capaz fusiona las mejores partes.
        const syn = await plainCall(
          strongest,
          `Eres el editor jefe de ${assistantName}. Recibes la misma consulta de un operador del panel Gravity Labs respondida por varios modelos. Sintetiza UNA respuesta final: conserva lo correcto, relevante y bien estructurado de cada una, elimina contradicciones y repeticiones, respeta el formato markdown/tablas y el tono de ${assistantName} (profesional y cercano). No menciones que hubo varios modelos ni que estás sintetizando — responde directo como ${assistantName}.`,
          `Consulta del operador:\n${text}\n\nRespuestas de los modelos:\n${runs
            .map((r, i) => `### Modelo ${i + 1} (${r.model.label})\n${r.reply}`)
            .join('\n\n')}\n\nRespuesta final de ${assistantName}:`,
          0.3,
        );
        reply = syn.text;
        usedModel = syn.model.id;
      } else {
        reply = runs[0].reply;
        usedModel = runs[0].model.id;
      }
    }
  } catch (err) {
    console.error('Entrophy model error', err);
    const detail = err instanceof Error ? err.message : String(err);
    await logDebug('asistente', 'error', `Error de modelo: ${detail}`, {
      mode: modeChoice,
      strategy,
    });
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

  await logDebug('asistente', 'debug', `Chat respondido (${usedModel})`, {
    pending_actions: pendingActions.map((p) => p.name),
    mode: modeChoice,
    strategy,
    texto: text.slice(0, 200),
  });

  return json({
    chat_id: chatId,
    reply,
    pending_actions: pendingActions,
    title,
    model: usedModel,
    ...(ensembleResults ? { ensemble: ensembleResults } : {}),
  });
}
