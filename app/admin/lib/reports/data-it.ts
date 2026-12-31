import type { ReportData } from './types';
import {
  type CoreData,
  type ReportCtx,
  inRange,
  periodLabel,
  num,
  fmtDate,
  monthKey,
  monthLabel,
  opName,
} from './ctx';

// ============================================================
// IT — operadores, API, Entrophy, workspace, salud
// ============================================================

// ---------- 17. Operadores y accesos ----------
export function reportOperadores(ctx: ReportCtx, data: CoreData): ReportData {
  const ops = data.operators;
  const active = ops.filter((o) => o.active);
  const issued = data.licenseEvents.filter((e) => inRange(e.created_at, ctx));
  const byOp = new Map<string, number>();
  for (const e of issued) {
    if (e.operator_id) byOp.set(e.operator_id, (byOp.get(e.operator_id) ?? 0) + 1);
  }

  return {
    id: 'operadores',
    title: 'Operadores y accesos',
    description: 'Cuentas del panel, roles, estado y actividad en el período.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Operadores', value: String(ops.length) },
      { label: 'Activos', value: String(active.length) },
      { label: 'Admins', value: String(ops.filter((o) => o.role === 'admin').length) },
    ],
    tables: [
      {
        columns: [
          { key: 'nombre', label: 'Nombre' },
          { key: 'email', label: 'Email' },
          { key: 'rol', label: 'Rol' },
          { key: 'estado', label: 'Estado' },
          { key: 'alta', label: 'Alta' },
          { key: 'acciones', label: 'Acciones período', align: 'right' },
        ],
        rows: ops.map((o) => ({
          nombre: o.full_name || '—',
          email: o.email,
          rol: o.role,
          estado: o.active ? 'Activo' : 'Inactivo',
          alta: fmtDate(o.created_at),
          acciones: byOp.get(o.id) ?? 0,
        })),
      },
    ],
    insights: active.length === 0 ? ['No hay operadores activos.'] : [],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 18. API keys ----------
export function reportApiKeys(ctx: ReportCtx, data: CoreData): ReportData {
  const keys = data.apiKeys;
  const active = keys.filter((k) => k.active);
  const neverUsed = active.filter((k) => !k.last_used_at);

  return {
    id: 'api-keys',
    title: 'Claves de API',
    description: 'API keys del sistema de validación de licencias.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Total keys', value: String(keys.length) },
      { label: 'Activas', value: String(active.length) },
      { label: 'Nunca usadas', value: String(neverUsed.length) },
    ],
    tables: [
      {
        columns: [
          { key: 'nombre', label: 'Nombre' },
          { key: 'prefijo', label: 'Prefijo' },
          { key: 'scopes', label: 'Scopes' },
          { key: 'estado', label: 'Estado' },
          { key: 'ultimo_uso', label: 'Último uso' },
          { key: 'alta', label: 'Creada' },
        ],
        rows: keys.map((k) => ({
          nombre: k.name,
          prefijo: k.key_prefix,
          scopes: (k.scopes ?? []).join(', ') || '—',
          estado: k.active ? 'Activa' : 'Revocada',
          ultimo_uso: fmtDate(k.last_used_at),
          alta: fmtDate(k.created_at),
        })),
      },
    ],
    insights:
      neverUsed.length > 0
        ? [`${neverUsed.length} key(s) activa(s) nunca se han usado — candidatas a revocación por higiene.`]
        : [],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 19. Uso de Entrophy ----------
export function reportUsoEntrophy(ctx: ReportCtx, data: CoreData): ReportData {
  const chats = data.entrophyChats.filter((c) => inRange(c.created_at, ctx));
  const chatIds = new Set(chats.map((c) => c.id));
  const messages = data.entrophyMessages.filter((m) => chatIds.has(m.chat_id));
  const userMsgs = messages.filter((m) => m.role === 'user');
  const byOp = new Map<string, { chats: number; msgs: number }>();
  for (const c of chats) {
    const r = byOp.get(c.operator_id) ?? { chats: 0, msgs: 0 };
    r.chats += 1;
    byOp.set(c.operator_id, r);
  }
  const msgsByChat = new Map<string, number>();
  for (const m of messages) msgsByChat.set(m.chat_id, (msgsByChat.get(m.chat_id) ?? 0) + 1);
  for (const c of chats) {
    const r = byOp.get(c.operator_id)!;
    r.msgs += msgsByChat.get(c.id) ?? 0;
  }
  const byMonth = new Map<string, number>();
  for (const m of userMsgs) {
    const k = monthKey(m.created_at);
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
  }

  return {
    id: 'uso-entrophy',
    title: 'Uso de Entrophy',
    description: 'Conversaciones y mensajes del asistente IA por operador.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Conversaciones', value: String(chats.length) },
      { label: 'Mensajes usuario', value: String(userMsgs.length) },
      { label: 'Operadores usando', value: String(byOp.size) },
    ],
    tables: [
      {
        title: 'Por operador',
        columns: [
          { key: 'operador', label: 'Operador' },
          { key: 'chats', label: 'Chats', align: 'right' },
          { key: 'msgs', label: 'Mensajes', align: 'right' },
        ],
        rows: [...byOp.entries()]
          .map(([id, r]) => ({ operador: opName(data.operators, id), chats: r.chats, msgs: r.msgs }))
          .sort((a, b) => b.msgs - a.msgs),
      },
      {
        title: 'Mensajes de usuario por mes',
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'n', label: 'Mensajes', align: 'right' },
        ],
        rows: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([mes, n]) => ({ mes: monthLabel(mes), n })),
      },
      {
        title: 'Conversaciones recientes',
        columns: [
          { key: 'titulo', label: 'Título' },
          { key: 'operador', label: 'Operador' },
          { key: 'creado', label: 'Creado' },
          { key: 'actualizado', label: 'Actualizado' },
        ],
        rows: chats.slice(0, 50).map((c) => ({
          titulo: c.title,
          operador: opName(data.operators, c.operator_id),
          creado: fmtDate(c.created_at),
          actualizado: fmtDate(c.updated_at),
        })),
      },
    ],
    insights:
      userMsgs.length > 0
        ? [`Promedio de ${num(userMsgs.length / Math.max(chats.length, 1))} mensajes por conversación.`]
        : ['Sin uso de Entrophy en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 20. Memoria recopilada por la IA ----------
export function reportMemoriaEntrophy(ctx: ReportCtx, data: CoreData): ReportData {
  const memories = data.aiMemories;
  const byOp = new Map<string, number>();
  for (const m of memories) byOp.set(m.operator_id, (byOp.get(m.operator_id) ?? 0) + 1);

  return {
    id: 'memoria-entrophy',
    title: 'Conocimiento recopilado por la IA',
    description: 'Memorias persistentes que Entrophy guarda por operador.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Memorias totales', value: String(memories.length) },
      { label: 'Operadores con memoria', value: String(byOp.size) },
      { label: 'Actualizadas 30d', value: String(memories.filter((m) => inRange(m.updated_at, { ...ctx, from: new Date(ctx.now.getTime() - 30 * 864e5), to: ctx.to })).length) },
    ],
    tables: [
      {
        title: 'Memorias por operador',
        columns: [
          { key: 'operador', label: 'Operador' },
          { key: 'memorias', label: 'Memorias', align: 'right' },
        ],
        rows: [...byOp.entries()]
          .map(([id, n]) => ({ operador: opName(data.operators, id), memorias: n }))
          .sort((a, b) => b.memorias - a.memorias),
      },
      {
        title: 'Contenido de memorias',
        columns: [
          { key: 'clave', label: 'Clave' },
          { key: 'valor', label: 'Valor' },
          { key: 'operador', label: 'Operador' },
          { key: 'actualizada', label: 'Actualizada' },
        ],
        rows: memories.slice(0, 200).map((m) => ({
          clave: m.key,
          valor: m.value.length > 120 ? `${m.value.slice(0, 120)}…` : m.value,
          operador: opName(data.operators, m.operator_id),
          actualizada: fmtDate(m.updated_at),
        })),
      },
    ],
    insights:
      memories.length > 0
        ? ['Estas memorias son el "conocimiento" que la IA acumula del negocio — revísalas para validar que no guarde datos sensibles.']
        : ['La IA aún no ha acumulado memorias.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 21. Workspace ----------
export function reportWorkspace(ctx: ReportCtx, data: CoreData): ReportData {
  const notes = data.notes.filter((n) => inRange(n.updated_at, ctx));
  const notebooks = data.notebooks;
  const byOp = new Map<string, { notes: number; notebooks: number }>();
  for (const n of notes) {
    const r = byOp.get(n.owner_id) ?? { notes: 0, notebooks: 0 };
    r.notes += 1;
    byOp.set(n.owner_id, r);
  }
  for (const nb of notebooks) {
    const r = byOp.get(nb.owner_id) ?? { notes: 0, notebooks: 0 };
    r.notebooks += 1;
    byOp.set(nb.owner_id, r);
  }
  const byMonth = new Map<string, number>();
  for (const n of notes) {
    const k = monthKey(n.updated_at);
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
  }

  return {
    id: 'workspace-actividad',
    title: 'Actividad del workspace',
    description: 'Notas y notebooks colaborativos por operador.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Notas activas (período)', value: String(notes.length) },
      { label: 'Notebooks', value: String(notebooks.length) },
      { label: 'Operadores', value: String(byOp.size) },
    ],
    tables: [
      {
        title: 'Por operador',
        columns: [
          { key: 'operador', label: 'Operador' },
          { key: 'notas', label: 'Notas', align: 'right' },
          { key: 'notebooks', label: 'Notebooks', align: 'right' },
        ],
        rows: [...byOp.entries()]
          .map(([id, r]) => ({ operador: opName(data.operators, id), ...r }))
          .sort((a, b) => b.notes - a.notes),
      },
      {
        title: 'Notas actualizadas por mes',
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'n', label: 'Notas', align: 'right' },
        ],
        rows: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([mes, n]) => ({ mes: monthLabel(mes), n })),
      },
    ],
    insights:
      notes.length === 0 ? ['Sin actividad de notas en el período.'] : [],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 22. Salud del sistema ----------
export function reportSaludSistema(ctx: ReportCtx, data: CoreData): ReportData {
  const logs = data.debugLogs.filter((l) => inRange(l.created_at, ctx));
  const errors = logs.filter((l) => l.level === 'error');
  const bySource = new Map<string, { total: number; errors: number }>();
  for (const l of logs) {
    const r = bySource.get(l.source) ?? { total: 0, errors: 0 };
    r.total += 1;
    if (l.level === 'error') r.errors += 1;
    bySource.set(l.source, r);
  }
  const healthLogs = logs.filter((l) => l.source === 'health');
  const healthFails = healthLogs.filter((l) => l.level === 'error');

  return {
    id: 'salud-sistema',
    title: 'Salud del sistema',
    description: 'Errores registrados y resultados de los self-checks automáticos.',
    area: 'IT',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Eventos de log', value: String(logs.length) },
      { label: 'Errores', value: String(errors.length) },
      { label: 'Self-checks fallidos', value: String(healthFails.length) },
      { label: 'Self-checks OK', value: String(healthLogs.filter((l) => l.level === 'info').length) },
    ],
    tables: [
      {
        title: 'Eventos por fuente',
        columns: [
          { key: 'fuente', label: 'Fuente' },
          { key: 'total', label: 'Eventos', align: 'right' },
          { key: 'errores', label: 'Errores', align: 'right' },
          { key: 'salud', label: 'Salud' },
        ],
        rows: [...bySource.entries()]
          .map(([fuente, r]) => ({
            fuente,
            total: r.total,
            errores: r.errors,
            salud: r.errors === 0 ? 'OK' : r.errors > r.total * 0.2 ? 'Crítica' : 'Degradada',
          }))
          .sort((a, b) => b.errores - a.errores),
      },
      {
        title: 'Errores recientes',
        columns: [
          { key: 'fecha', label: 'Fecha' },
          { key: 'fuente', label: 'Fuente' },
          { key: 'mensaje', label: 'Mensaje' },
        ],
        rows: errors.slice(0, 50).map((l) => ({
          fecha: fmtDate(l.created_at),
          fuente: l.source,
          mensaje: l.message.length > 140 ? `${l.message.slice(0, 140)}…` : l.message,
        })),
      },
    ],
    insights:
      errors.length > 20
        ? ['Volumen alto de errores — revisar /admin/debug para el detalle.']
        : healthFails.length > 0
          ? [`${healthFails.length} self-check(s) fallaron en el período.`]
          : ['Sistema estable en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}
