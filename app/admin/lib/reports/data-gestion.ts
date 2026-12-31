import type { ReportData } from './types';
import {
  type CoreData,
  type ReportCtx,
  inRange,
  periodLabel,
  fmtDate,
  monthKey,
  monthLabel,
  opName,
} from './ctx';

// ============================================================
// GESTIÓN — debug, notificaciones, auditoría crítica
// ============================================================

// ---------- 23. Errores y eventos de debug ----------
export function reportErroresDebug(ctx: ReportCtx, data: CoreData): ReportData {
  const logs = data.debugLogs.filter((l) => inRange(l.created_at, ctx));
  const byLevel = new Map<string, number>();
  const bySource = new Map<string, number>();
  for (const l of logs) {
    byLevel.set(l.level, (byLevel.get(l.level) ?? 0) + 1);
    bySource.set(l.source, (bySource.get(l.source) ?? 0) + 1);
  }
  const errors = logs.filter((l) => l.level === 'error');
  const byMonth = new Map<string, Map<string, number>>();
  for (const l of errors) {
    const k = monthKey(l.created_at);
    const m = byMonth.get(k) ?? new Map<string, number>();
    m.set(l.source, (m.get(l.source) ?? 0) + 1);
    byMonth.set(k, m);
  }

  return {
    id: 'errores-debug',
    title: 'Errores y eventos de debug',
    description: 'Registro técnico de fallos por fuente y nivel.',
    area: 'Gestión',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Eventos', value: String(logs.length) },
      { label: 'Errores', value: String(errors.length) },
      { label: 'Fuentes', value: String(bySource.size) },
    ],
    tables: [
      {
        title: 'Por nivel',
        columns: [
          { key: 'nivel', label: 'Nivel' },
          { key: 'n', label: 'Eventos', align: 'right' },
        ],
        rows: [...byLevel.entries()].map(([nivel, n]) => ({ nivel, n })),
      },
      {
        title: 'Errores por fuente y mes',
        columns: [
          { key: 'fuente', label: 'Fuente' },
          ...[...byMonth.keys()].sort().map((k) => ({ key: k, label: monthLabel(k), align: 'right' as const })),
          { key: 'total', label: 'Total', align: 'right' as const },
        ],
        rows: (() => {
          const sources = new Set(errors.map((e) => e.source));
          return [...sources].map((src) => {
            const row: Record<string, string | number> = { fuente: src };
            let total = 0;
            for (const k of [...byMonth.keys()].sort()) {
              const v = byMonth.get(k)?.get(src) ?? 0;
              row[k] = v;
              total += v;
            }
            row.total = total;
            return row;
          }).sort((a, b) => Number(b.total) - Number(a.total));
        })(),
      },
      {
        title: 'Detalle de errores',
        columns: [
          { key: 'fecha', label: 'Fecha' },
          { key: 'fuente', label: 'Fuente' },
          { key: 'mensaje', label: 'Mensaje' },
        ],
        rows: errors.slice(0, 100).map((l) => ({
          fecha: fmtDate(l.created_at),
          fuente: l.source,
          mensaje: l.message.length > 160 ? `${l.message.slice(0, 160)}…` : l.message,
        })),
      },
    ],
    insights:
      errors.length > 0
        ? [`Fuente con más errores: ${[...bySource.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—'}.`]
        : ['Sin errores registrados en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 24. Notificaciones ----------
export function reportNotificaciones(ctx: ReportCtx, data: CoreData): ReportData {
  const ntf = data.notifications.filter((n) => inRange(n.created_at, ctx));
  const byLevel = new Map<string, number>();
  const byType = new Map<string, number>();
  for (const n of ntf) {
    byLevel.set(n.level, (byLevel.get(n.level) ?? 0) + 1);
    const type = n.dedupe_key?.split(':')[0] ?? 'other';
    byType.set(type, (byType.get(type) ?? 0) + 1);
  }
  const unread = ntf.filter((n) => !n.read_at).length;

  return {
    id: 'notificaciones',
    title: 'Notificaciones emitidas',
    description: 'Alertas del sistema por nivel y tipo.',
    area: 'Gestión',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Notificaciones', value: String(ntf.length) },
      { label: 'Críticas', value: String(byLevel.get('critical') ?? 0) },
      { label: 'Sin leer', value: String(unread) },
    ],
    tables: [
      {
        title: 'Por nivel',
        columns: [
          { key: 'nivel', label: 'Nivel' },
          { key: 'n', label: 'Cantidad', align: 'right' },
        ],
        rows: [...byLevel.entries()].map(([nivel, n]) => ({ nivel, n })),
      },
      {
        title: 'Por tipo',
        columns: [
          { key: 'tipo', label: 'Tipo' },
          { key: 'n', label: 'Cantidad', align: 'right' },
        ],
        rows: [...byType.entries()].map(([tipo, n]) => ({ tipo, n })).sort((a, b) => b.n - a.n),
      },
      {
        title: 'Detalle reciente',
        columns: [
          { key: 'fecha', label: 'Fecha' },
          { key: 'nivel', label: 'Nivel' },
          { key: 'titulo', label: 'Título' },
          { key: 'estado', label: 'Estado' },
        ],
        rows: ntf.slice(0, 100).map((n) => ({
          fecha: fmtDate(n.created_at),
          nivel: n.level,
          titulo: n.title,
          estado: n.read_at ? 'Leída' : 'Nueva',
        })),
      },
    ],
    insights:
      (byLevel.get('critical') ?? 0) > 5
        ? ['Volumen alto de alertas críticas — revisar salud del sistema.']
        : [],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 25. Auditoría crítica ----------
export function reportAuditoriaCritica(ctx: ReportCtx, data: CoreData): ReportData {
  const events = data.licenseEvents.filter(
    (e) => inRange(e.created_at, ctx) && (e.totp_verified || ['revoked', 'suspended', 'reactivated'].includes(e.action)),
  );
  const byAction = new Map<string, number>();
  for (const e of events) byAction.set(e.action, (byAction.get(e.action) ?? 0) + 1);

  const rows = events.slice(0, 200).map((e) => ({
    fecha: fmtDate(e.created_at),
    accion: e.action,
    licencia: e.license_id ? data.licenses.find((l) => l.id === e.license_id)?.license_key ?? '—' : '—',
    cliente: e.client_id ? data.clients.find((c) => c.id === e.client_id)?.name ?? '—' : '—',
    operador: opName(data.operators, e.operator_id),
    totp: e.totp_verified ? 'Verificado' : '—',
  }));

  return {
    id: 'auditoria-critica',
    title: 'Auditoría de acciones críticas',
    description: 'Acciones sensibles: revocaciones, suspensiones y operaciones con TOTP.',
    area: 'Gestión',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Eventos críticos', value: String(events.length) },
      { label: 'Con TOTP', value: String(events.filter((e) => e.totp_verified).length) },
      { label: 'Revocaciones', value: String(byAction.get('revoked') ?? 0) },
    ],
    tables: [
      {
        title: 'Por tipo de acción',
        columns: [
          { key: 'accion', label: 'Acción' },
          { key: 'n', label: 'Veces', align: 'right' },
        ],
        rows: [...byAction.entries()].map(([accion, n]) => ({ accion, n })).sort((a, b) => b.n - a.n),
      },
      {
        title: 'Detalle',
        columns: [
          { key: 'fecha', label: 'Fecha' },
          { key: 'accion', label: 'Acción' },
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'operador', label: 'Operador' },
          { key: 'totp', label: 'TOTP' },
        ],
        rows,
      },
    ],
    insights:
      events.length === 0
        ? ['Sin acciones críticas en el período.']
        : ['Toda acción con TOTP queda registrada con operador y timestamp — trazabilidad completa.'],
    generatedAt: ctx.now.toISOString(),
  };
}
