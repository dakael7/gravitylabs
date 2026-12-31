import type { ReportData } from './types';
import {
  type CoreData,
  type ReportCtx,
  inRange,
  periodLabel,
  money,
  fmtMoneyMap,
  sumByCurrency,
  num,
  pct,
  fmtDate,
  monthKey,
  monthLabel,
  opName,
} from './ctx';
import type { License } from '../../lib';

// ============================================================
// OPERACIÓN — licencias, operadores, dispositivos
// ============================================================

const STATUS_LABEL: Record<string, string> = {
  active: 'Activa',
  expiring_soon: 'Por vencer',
  expired: 'Vencida',
  suspended: 'Suspendida',
  revoked: 'Revocada',
  pending_payment: 'Pend. pago',
  pending: 'Pend. aprobación',
  archived: 'Archivada',
};

const EVENT_LABEL: Record<string, string> = {
  issued: 'Emitida',
  renewed: 'Renovada',
  extended: 'Extendida',
  suspended: 'Suspendida',
  reactivated: 'Reactivada',
  revoked: 'Revocada',
  payment_registered: 'Pago registrado',
  edited: 'Editada',
  client_created: 'Cliente creado',
};

function licName(l: License, data: CoreData): string {
  return l.product_name ?? data.products.find((p) => p.id === l.product_id)?.name ?? l.product ?? '—';
}

// ---------- 12. Estado de licencias ----------
export function reportEstadoLicencias(ctx: ReportCtx, data: CoreData): ReportData {
  const licenses = data.licenses;
  const counts = new Map<string, number>();
  const moneyByStatus = new Map<string, Map<string, number>>();
  for (const l of licenses) {
    counts.set(l.effective_status, (counts.get(l.effective_status) ?? 0) + 1);
    if (l.amount !== null) {
      const m = moneyByStatus.get(l.effective_status) ?? new Map<string, number>();
      m.set(l.currency, (m.get(l.currency) ?? 0) + Number(l.amount));
      moneyByStatus.set(l.effective_status, m);
    }
  }
  const order = ['active', 'expiring_soon', 'pending_payment', 'pending', 'expired', 'suspended', 'revoked', 'archived'];
  const vigente = licenses.filter((l) => ['active', 'expiring_soon'].includes(l.effective_status));
  const porCobrar = licenses.filter((l) => l.payment_status === 'overdue' || l.payment_status === 'pending');

  return {
    id: 'estado-licencias',
    title: 'Estado de licencias',
    description: 'Fotografía actual del portafolio de licencias.',
    area: 'Operación',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Total licencias', value: String(licenses.length) },
      { label: 'Vigentes', value: String(vigente.length) },
      { label: 'Por vencer (14d)', value: String(counts.get('expiring_soon') ?? 0) },
      { label: 'Por cobrar', value: fmtMoneyMap(sumByCurrency(porCobrar, (l) => ({ amount: l.amount, currency: l.currency }))) },
    ],
    tables: [
      {
        columns: [
          { key: 'estado', label: 'Estado' },
          { key: 'n', label: 'Cantidad', align: 'right' },
          { key: 'pct', label: '%', align: 'right' },
          { key: 'monto', label: 'Monto licencias', align: 'right' },
        ],
        rows: order
          .filter((s) => counts.has(s))
          .map((s) => ({
            estado: STATUS_LABEL[s] ?? s,
            n: counts.get(s)!,
            pct: pct(counts.get(s)!, licenses.length),
            monto: fmtMoneyMap(moneyByStatus.get(s) ?? new Map()),
          })),
      },
      {
        title: 'Vigentes por producto',
        columns: [
          { key: 'producto', label: 'Producto' },
          { key: 'n', label: 'Vigentes', align: 'right' },
        ],
        rows: (() => {
          const m = new Map<string, number>();
          for (const l of vigente) m.set(licName(l, data), (m.get(licName(l, data)) ?? 0) + 1);
          return [...m.entries()].map(([producto, n]) => ({ producto, n })).sort((a, b) => b.n - a.n);
        })(),
      },
    ],
    insights: [
      `${pct(counts.get('active') ?? 0, licenses.length)} del portafolio está activo; ${counts.get('expiring_soon') ?? 0} por vencer en la ventana configurada.`,
    ],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 13. Licencias por operador ----------
export function reportLicenciasPorOperador(ctx: ReportCtx, data: CoreData): ReportData {
  const events = data.licenseEvents.filter((e) => inRange(e.created_at, ctx) && e.action === 'issued');
  const byOp = new Map<string, { issued: number; approved: number; totalAmount: Map<string, number> }>();
  for (const e of events) {
    const id = e.operator_id ?? '—';
    const row = byOp.get(id) ?? { issued: 0, approved: 0, totalAmount: new Map<string, number>() };
    row.issued += 1;
    const lic = e.license_id ? data.licenses.find((l) => l.id === e.license_id) : null;
    if (lic?.amount !== null && lic?.amount !== undefined) {
      row.totalAmount.set(lic.currency, (row.totalAmount.get(lic.currency) ?? 0) + Number(lic.amount));
    }
    byOp.set(id, row);
  }
  for (const l of data.licenses) {
    if (!inRange(l.created_at, ctx) || !l.approved_by) continue;
    const row = byOp.get(l.approved_by) ?? { issued: 0, approved: 0, totalAmount: new Map<string, number>() };
    row.approved += 1;
    byOp.set(l.approved_by, row);
  }

  const rows = [...byOp.entries()]
    .map(([id, r]) => ({
      operador: opName(data.operators, id === '—' ? null : id),
      emitidas: r.issued,
      aprobadas: r.approved,
      monto: fmtMoneyMap(r.totalAmount),
    }))
    .sort((a, b) => b.emitidas - a.emitidas);

  return {
    id: 'licencias-por-operador',
    title: 'Productividad por operador',
    description: 'Licencias emitidas y aprobadas por cada miembro del equipo.',
    area: 'Operación',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Operadores activos', value: String(rows.length) },
      { label: 'Licencias emitidas', value: String(events.length) },
    ],
    tables: [
      {
        columns: [
          { key: 'operador', label: 'Operador' },
          { key: 'emitidas', label: 'Emitidas', align: 'right' },
          { key: 'aprobadas', label: 'Aprobadas', align: 'right' },
          { key: 'monto', label: 'Monto emitido', align: 'right' },
        ],
        rows,
      },
    ],
    insights:
      rows.length > 1
        ? [`${rows[0].operador} lidera en emisión con ${rows[0].emitidas} licencia(s).`]
        : ['Datos insuficientes para comparar.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 14. Eventos de licencia ----------
export function reportEventosLicencia(ctx: ReportCtx, data: CoreData): ReportData {
  const events = data.licenseEvents.filter((e) => inRange(e.created_at, ctx));
  const byAction = new Map<string, number>();
  const byMonth = new Map<string, Map<string, number>>();
  for (const e of events) {
    byAction.set(e.action, (byAction.get(e.action) ?? 0) + 1);
    const k = monthKey(e.created_at);
    const m = byMonth.get(k) ?? new Map<string, number>();
    m.set(e.action, (m.get(e.action) ?? 0) + 1);
    byMonth.set(k, m);
  }
  const months = [...byMonth.keys()].sort();
  const actions = [...byAction.keys()].sort();

  const recent = events.slice(0, 100).map((e) => ({
    fecha: fmtDate(e.created_at),
    accion: EVENT_LABEL[e.action] ?? e.action,
    licencia: e.license_id ? data.licenses.find((l) => l.id === e.license_id)?.license_key ?? '—' : '—',
    cliente: e.client_id ? data.clients.find((c) => c.id === e.client_id)?.name ?? '—' : '—',
    operador: opName(data.operators, e.operator_id),
    totp: e.totp_verified ? 'Sí' : '—',
  }));

  return {
    id: 'eventos-licencia',
    title: 'Eventos de licencia',
    description: 'Toda la actividad registrada sobre licencias en el período.',
    area: 'Operación',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Eventos', value: String(events.length) },
      { label: 'Acciones distintas', value: String(byAction.size) },
      { label: 'Con TOTP', value: String(events.filter((e) => e.totp_verified).length) },
    ],
    tables: [
      {
        title: 'Eventos por mes y acción',
        columns: [
          { key: 'mes', label: 'Mes' },
          ...actions.map((a) => ({ key: a, label: EVENT_LABEL[a] ?? a, align: 'right' as const })),
          { key: 'total', label: 'Total', align: 'right' as const },
        ],
        rows: months.map((k) => {
          const m = byMonth.get(k)!;
          const row: Record<string, string | number> = { mes: monthLabel(k) };
          let total = 0;
          for (const a of actions) {
            row[a] = m.get(a) ?? 0;
            total += m.get(a) ?? 0;
          }
          row.total = total;
          return row;
        }),
      },
      {
        title: 'Detalle reciente (100)',
        columns: [
          { key: 'fecha', label: 'Fecha' },
          { key: 'accion', label: 'Acción' },
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'operador', label: 'Operador' },
          { key: 'totp', label: 'TOTP', align: 'right' },
        ],
        rows: recent,
      },
    ],
    insights:
      events.length > 0
        ? [`Acción más frecuente: ${EVENT_LABEL[[...byAction.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''] ?? '—'}.`]
        : ['Sin eventos en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 15. Uso de dispositivos ----------
export function reportUsoDispositivos(ctx: ReportCtx, data: CoreData): ReportData {
  const devices = data.devices;
  const active = devices.filter((d) => d.status === 'active');
  const online = devices.filter((d) => d.connection === 'online');
  const byProduct = new Map<string, { total: number; active: number; online: number }>();
  for (const d of devices) {
    const name = d.product_name ?? '—';
    const r = byProduct.get(name) ?? { total: 0, active: 0, online: 0 };
    r.total += 1;
    if (d.status === 'active') r.active += 1;
    if (d.connection === 'online') r.online += 1;
    byProduct.set(name, r);
  }
  const licensesWithDevices = new Set(devices.map((d) => d.license_id)).size;
  const avgPerLicense = licensesWithDevices ? devices.length / licensesWithDevices : 0;

  return {
    id: 'uso-dispositivos',
    title: 'Uso de dispositivos',
    description: 'Dispositivos vinculados, conectados y capacidad disponible.',
    area: 'Operación',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Dispositivos registrados', value: String(devices.length) },
      { label: 'Activos', value: String(active.length) },
      { label: 'En línea ahora', value: String(online.length) },
      { label: 'Prom. por licencia', value: num(avgPerLicense) },
    ],
    tables: [
      {
        title: 'Por producto',
        columns: [
          { key: 'producto', label: 'Producto' },
          { key: 'total', label: 'Registrados', align: 'right' },
          { key: 'activos', label: 'Activos', align: 'right' },
          { key: 'online', label: 'En línea', align: 'right' },
        ],
        rows: [...byProduct.entries()].map(([producto, r]) => ({ producto, ...r })),
      },
      {
        title: 'Detalle de dispositivos',
        columns: [
          { key: 'dispositivo', label: 'Dispositivo' },
          { key: 'producto', label: 'Producto' },
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'estado', label: 'Estado' },
          { key: 'conexion', label: 'Conexión' },
          { key: 'ultimo', label: 'Último visto' },
        ],
        rows: devices.slice(0, 100).map((d) => ({
          dispositivo: d.device_name ?? d.device_id.slice(0, 12),
          producto: d.product_name ?? '—',
          licencia: d.license_key ?? '—',
          cliente: d.client_name ?? '—',
          estado: d.status,
          conexion: d.connection ?? '—',
          ultimo: fmtDate(d.last_seen_at),
        })),
      },
    ],
    insights:
      online.length < active.length * 0.3 && active.length > 0
        ? ['Menos del 30% de dispositivos activos están en línea — posible baja adopción o clientes inactivos.']
        : ['Adopción de dispositivos dentro de lo esperado.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 16. Licencias en riesgo ----------
export function reportLicenciasRiesgo(ctx: ReportCtx, data: CoreData): ReportData {
  const risk = data.licenses.filter((l) =>
    ['suspended', 'revoked', 'expired'].includes(l.effective_status),
  );
  const byStatus = new Map<string, number>();
  const byReason = new Map<string, number>();
  for (const l of risk) {
    byStatus.set(l.effective_status, (byStatus.get(l.effective_status) ?? 0) + 1);
    if (l.effective_status === 'revoked' && l.revoke_reason) {
      byReason.set(l.revoke_reason, (byReason.get(l.revoke_reason) ?? 0) + 1);
    }
  }

  return {
    id: 'licencias-riesgo',
    title: 'Licencias en riesgo',
    description: 'Suspendidas, revocadas y vencidas con motivos.',
    area: 'Operación',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'En riesgo total', value: String(risk.length) },
      { label: 'Revocadas', value: String(byStatus.get('revoked') ?? 0) },
      { label: 'Suspendidas', value: String(byStatus.get('suspended') ?? 0) },
      { label: 'Vencidas', value: String(byStatus.get('expired') ?? 0) },
    ],
    tables: [
      {
        title: 'Motivos de revocación',
        columns: [
          { key: 'motivo', label: 'Motivo' },
          { key: 'n', label: 'Veces', align: 'right' },
        ],
        rows: [...byReason.entries()].map(([motivo, n]) => ({ motivo, n })),
      },
      {
        title: 'Detalle',
        columns: [
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'producto', label: 'Producto' },
          { key: 'estado', label: 'Estado' },
          { key: 'vence', label: 'Venció' },
          { key: 'motivo', label: 'Motivo' },
          { key: 'monto', label: 'Monto', align: 'right' },
        ],
        rows: risk.slice(0, 100).map((l) => ({
          licencia: l.license_key,
          cliente: l.client_name ?? '—',
          producto: licName(l, data),
          estado: STATUS_LABEL[l.effective_status] ?? l.effective_status,
          vence: fmtDate(l.expires_at),
          motivo: l.revoke_reason ?? '—',
          monto: l.amount === null ? '—' : money(l.amount, l.currency),
        })),
      },
    ],
    insights:
      (byStatus.get('revoked') ?? 0) > 0
        ? [`${byStatus.get('revoked')} licencia(s) revocada(s) — revisar si el motivo es recurrente para ajustar términos de servicio.`]
        : ['Sin revocaciones registradas.'],
    generatedAt: ctx.now.toISOString(),
  };
}
