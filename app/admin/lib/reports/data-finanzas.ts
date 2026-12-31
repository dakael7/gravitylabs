import type { ReportData, ReportTable } from './types';
import {
  type CoreData,
  type ReportCtx,
  inRange,
  periodLabel,
  money,
  fmtMoneyMap,
  sumByCurrency,
  pct,
  fmtDate,
  monthKey,
  monthLabel,
} from './ctx';
import type { License } from '../../lib';

// ============================================================
// FINANZAS — reportes orientados a decisiones de dinero
// ============================================================

const ACTIVE_LIKE = new Set(['active', 'expiring_soon']);

function productName(l: License, data: CoreData): string {
  return l.product_name ?? data.products.find((p) => p.id === l.product_id)?.name ?? l.product ?? 'Sin producto';
}

function clientName(l: License): string {
  return l.client_name ?? '—';
}

function licenseMoney(l: License) {
  return { amount: l.amount, currency: l.currency };
}

// ---------- 1. Rentabilidad por aplicación ----------
export function reportRentabilidadApps(ctx: ReportCtx, data: CoreData): ReportData {
  const licenses = data.licenses.filter((l) => inRange(l.created_at, ctx));
  const byProduct = new Map<string, License[]>();
  for (const l of licenses) {
    const name = productName(l, data);
    const arr = byProduct.get(name) ?? [];
    arr.push(l);
    byProduct.set(name, arr);
  }

  interface ProdStats {
    name: string;
    total: number;
    vigentes: number;
    renovadas: number;
    churned: number; // expired+suspended+revoked
    ingresos: Map<string, number>;
    mrr: Map<string, number>;
    ticket: Map<string, number>;
    crecimiento: number | null; // % ingresos últimos 3m vs 3m previos
  }

  const stats: ProdStats[] = [...byProduct.entries()].map(([name, ls]) => {
    const now = ctx.now.getTime();
    const last3 = now - 90 * 864e5;
    const prev3 = now - 180 * 864e5;
    let cur = 0;
    let prev = 0;
    const curCur = new Map<string, number>();
    const prevCur = new Map<string, number>();
    for (const l of ls) {
      const t = new Date(l.created_at).getTime();
      const amt = Number(l.amount ?? 0);
      if (l.amount !== null && t >= last3) {
        cur += amt;
        curCur.set(l.currency, (curCur.get(l.currency) ?? 0) + amt);
      }
      if (l.amount !== null && t >= prev3 && t < last3) {
        prev += amt;
        prevCur.set(l.currency, (prevCur.get(l.currency) ?? 0) + amt);
      }
    }
    // MRR: monto mensualizado de licencias vigentes
    const mrr = new Map<string, number>();
    for (const l of ls) {
      if (!ACTIVE_LIKE.has(l.effective_status) || l.amount === null) continue;
      const days = Math.max(l.duration_days, 1);
      const monthly = (Number(l.amount) / days) * 30;
      mrr.set(l.currency, (mrr.get(l.currency) ?? 0) + monthly);
    }
    const ingresos = sumByCurrency(ls, licenseMoney);
    const ticket = new Map<string, number>();
    for (const [c, s] of ingresos) ticket.set(c, s / Math.max(ls.filter((l) => l.currency === c).length, 1));
    const crecimiento = prev > 0 ? ((cur - prev) / prev) * 100 : cur > 0 ? 100 : null;
    return {
      name,
      total: ls.length,
      vigentes: ls.filter((l) => ACTIVE_LIKE.has(l.effective_status)).length,
      renovadas: ls.filter((l) => l.renewed_from_id).length,
      churned: ls.filter((l) => ['expired', 'suspended', 'revoked'].includes(l.effective_status)).length,
      ingresos,
      mrr,
      ticket,
      crecimiento,
    };
  }).sort((a, b) => {
    const ma = [...a.mrr.values()].reduce((x, y) => x + y, 0);
    const mb = [...b.mrr.values()].reduce((x, y) => x + y, 0);
    return mb - ma;
  });

  // Puntaje 0-100 por app: MRR(40) + crecimiento(20) + retención(20) + ticket relativo(20)
  const maxMrr = Math.max(...stats.map((s) => [...s.mrr.values()].reduce((a, b) => a + b, 0)), 1);
  const maxTicket = Math.max(...stats.map((s) => [...s.ticket.values()].reduce((a, b) => a + b, 0)), 1);
  const scored = stats.map((s) => {
    const mrrSum = [...s.mrr.values()].reduce((a, b) => a + b, 0);
    const ticketSum = [...s.ticket.values()].reduce((a, b) => a + b, 0);
    const retention = s.total ? (s.vigentes + s.renovadas) / s.total : 0;
    const growth = s.crecimiento === null ? 0.5 : Math.max(0, Math.min(1, (s.crecimiento + 50) / 100));
    const score =
      (mrrSum / maxMrr) * 40 + growth * 20 + retention * 20 + (ticketSum / maxTicket) * 20;
    return { ...s, score };
  });

  const best = scored[0];
  const insights: string[] = [];
  if (best) {
    const reasons: string[] = [];
    if (best.mrr.size) reasons.push(`mayor ingreso recurrente (${fmtMoneyMap(best.mrr)}/mes)`);
    const churnRate = best.total ? (best.churned / best.total) * 100 : 0;
    if (churnRate < 15) reasons.push(`baja deserción (${churnRate.toFixed(0)}% de licencias caídas)`);
    if (best.renovadas > 0) reasons.push(`${best.renovadas} renovación(es) — demanda recurrente`);
    if (best.crecimiento !== null && best.crecimiento > 20) reasons.push(`crecimiento ${best.crecimiento.toFixed(0)}% vs trimestre anterior`);
    insights.push(
      `La app líder es ${best.name} (puntaje ${best.score.toFixed(0)}/100)${reasons.length ? `: ${reasons.join(', ')}.` : '.'}`,
    );
    const worst = scored[scored.length - 1];
    if (worst && worst.name !== best.name) {
      const wChurn = worst.total ? (worst.churned / worst.total) * 100 : 0;
      insights.push(
        `${worst.name} es la más débil (puntaje ${worst.score.toFixed(0)}): ${wChurn.toFixed(0)}% de sus licencias están caídas o en riesgo — revisar pricing o propuesta de valor.`,
      );
    }
  }

  const tables: ReportTable[] = [
    {
      title: 'Desempeño por aplicación',
      columns: [
        { key: 'app', label: 'Aplicación' },
        { key: 'score', label: 'Puntaje', align: 'right' },
        { key: 'licencias', label: 'Licencias', align: 'right' },
        { key: 'vigentes', label: 'Vigentes', align: 'right' },
        { key: 'renovadas', label: 'Renovaciones', align: 'right' },
        { key: 'churn', label: 'Caídas', align: 'right' },
        { key: 'ingresos', label: 'Ingresos', align: 'right' },
        { key: 'mrr', label: 'MRR est.', align: 'right' },
        { key: 'ticket', label: 'Ticket prom.', align: 'right' },
        { key: 'crecimiento', label: 'Crecimiento', align: 'right' },
      ],
      rows: scored.map((s) => ({
        app: s.name,
        score: s.score.toFixed(0),
        licencias: s.total,
        vigentes: s.vigentes,
        renovadas: s.renovadas,
        churn: s.total ? pct(s.churned, s.total) : '—',
        ingresos: fmtMoneyMap(s.ingresos),
        mrr: fmtMoneyMap(s.mrr),
        ticket: fmtMoneyMap(s.ticket),
        crecimiento: s.crecimiento === null ? '—' : `${s.crecimiento >= 0 ? '+' : ''}${s.crecimiento.toFixed(0)}%`,
      })),
    },
    {
      title: 'Licencias por aplicación y estado',
      columns: [
        { key: 'app', label: 'Aplicación' },
        { key: 'estado', label: 'Estado' },
        { key: 'n', label: 'Cantidad', align: 'right' },
      ],
      rows: scored.flatMap((s) => {
        const counts = new Map<string, number>();
        for (const l of byProduct.get(s.name) ?? []) {
          counts.set(l.effective_status, (counts.get(l.effective_status) ?? 0) + 1);
        }
        return [...counts.entries()].map(([estado, n]) => ({ app: s.name, estado, n }));
      }),
    },
  ];

  return {
    id: 'rentabilidad-apps',
    title: 'Rentabilidad por aplicación',
    description: 'Desempeño económico comparado de cada app del portafolio.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Apps analizadas', value: String(scored.length) },
      {
        label: 'App líder',
        value: best?.name ?? '—',
        hint: best ? `Puntaje ${best.score.toFixed(0)}/100` : undefined,
      },
      {
        label: 'MRR total estimado',
        value: fmtMoneyMap(
          scored.reduce((acc, s) => {
            for (const [c, v] of s.mrr) acc.set(c, (acc.get(c) ?? 0) + v);
            return acc;
          }, new Map<string, number>()),
        ),
      },
    ],
    tables,
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 2. Facturación mensual ----------
export function reportFacturacionMensual(ctx: ReportCtx, data: CoreData): ReportData {
  const licenses = data.licenses.filter((l) => inRange(l.created_at, ctx));
  const buckets = new Map<string, { count: number; money: Map<string, number> }>();
  for (const l of licenses) {
    const k = monthKey(l.created_at);
    const b = buckets.get(k) ?? { count: 0, money: new Map<string, number>() };
    b.count += 1;
    if (l.amount !== null) b.money.set(l.currency, (b.money.get(l.currency) ?? 0) + Number(l.amount));
    buckets.set(k, b);
  }
  const keys = [...buckets.keys()].sort();
  const totalMoney = new Map<string, number>();
  let totalCount = 0;
  for (const b of buckets.values()) {
    totalCount += b.count;
    for (const [c, v] of b.money) totalMoney.set(c, (totalMoney.get(c) ?? 0) + v);
  }

  const best = keys.reduce((a, b) => {
    const sa = [...(buckets.get(a)?.money.values() ?? [0])].reduce((x, y) => x + y, 0);
    const sb = [...(buckets.get(b)?.money.values() ?? [0])].reduce((x, y) => x + y, 0);
    return sb > sa ? b : a;
  }, keys[0] ?? '');

  return {
    id: 'facturacion-mensual',
    title: 'Facturación mensual',
    description: 'Licencias emitidas e ingresos reconocidos por mes.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Meses con ventas', value: String(keys.length) },
      { label: 'Total licencias', value: String(totalCount) },
      { label: 'Facturación total', value: fmtMoneyMap(totalMoney) },
      { label: 'Mejor mes', value: best ? monthLabel(best) : '—' },
    ],
    tables: [
      {
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'licencias', label: 'Licencias', align: 'right' },
          { key: 'facturacion', label: 'Facturación', align: 'right' },
        ],
        rows: keys.map((k) => ({
          mes: monthLabel(k),
          licencias: buckets.get(k)!.count,
          facturacion: fmtMoneyMap(buckets.get(k)!.money),
        })),
      },
    ],
    insights: best
      ? [`El mes con mayor facturación fue ${monthLabel(best)}.`]
      : ['Sin ventas en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- helpers de cliente ----------
interface ClientStats {
  id: string;
  name: string;
  rif: string;
  licencias: number;
  vigentes: number;
  ingresos: Map<string, number>;
  deuda: Map<string, number>;
  overdueCount: number;
  expiredCount: number;
  renewedCount: number;
  lastSale: string;
}

function clientStats(data: CoreData): ClientStats[] {
  const map = new Map<string, ClientStats>();
  for (const l of data.licenses) {
    const c = data.clients.find((x) => x.id === l.client_id);
    const key = l.client_id;
    const row = map.get(key) ?? {
      id: key,
      name: clientName(l),
      rif: c?.rif ?? '—',
      licencias: 0,
      vigentes: 0,
      ingresos: new Map(),
      deuda: new Map(),
      overdueCount: 0,
      expiredCount: 0,
      renewedCount: 0,
      lastSale: '',
    };
    row.licencias += 1;
    if (ACTIVE_LIKE.has(l.effective_status)) row.vigentes += 1;
    if (l.amount !== null) row.ingresos.set(l.currency, (row.ingresos.get(l.currency) ?? 0) + Number(l.amount));
    if (l.payment_status === 'overdue' || l.payment_status === 'pending') {
      if (l.amount !== null) row.deuda.set(l.currency, (row.deuda.get(l.currency) ?? 0) + Number(l.amount));
      if (l.payment_status === 'overdue') row.overdueCount += 1;
    }
    if (['expired', 'suspended', 'revoked'].includes(l.effective_status)) row.expiredCount += 1;
    if (l.renewed_from_id) row.renewedCount += 1;
    if (l.created_at > row.lastSale) row.lastSale = l.created_at;
    map.set(key, row);
  }
  return [...map.values()];
}

// ---------- 3. Top 10 mejores clientes ----------
export function reportTopClientes(ctx: ReportCtx, data: CoreData): ReportData {
  const stats = clientStats(data)
    .sort((a, b) => {
      const sa = [...a.ingresos.values()].reduce((x, y) => x + y, 0);
      const sb = [...b.ingresos.values()].reduce((x, y) => x + y, 0);
      return sb - sa;
    })
    .slice(0, 10);

  const revenueShare = (s: ClientStats) => {
    const total = [...stats.reduce((m, x) => {
      for (const [c, v] of x.ingresos) m.set(c, (m.get(c) ?? 0) + v);
      return m;
    }, new Map<string, number>()).values()].reduce((a, b) => a + b, 0);
    const mine = [...s.ingresos.values()].reduce((a, b) => a + b, 0);
    return total ? (mine / total) * 100 : 0;
  };

  const insights = stats.length
    ? [
        `Los 10 mejores clientes concentran ${stats.reduce((a, s) => a + revenueShare(s), 0).toFixed(0)}% de la facturación del top.`,
        stats[0]
          ? `${stats[0].name} es el cliente más valioso: ${fmtMoneyMap(stats[0].ingresos)} en ${stats[0].licencias} licencia(s).`
          : '',
      ].filter(Boolean)
    : ['Sin clientes con facturación registrada.'];

  return {
    id: 'top-clientes',
    title: 'Top 10 mejores clientes',
    description: 'Mayores contribuidores por facturación acumulada.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Clientes en ranking', value: String(stats.length) },
      {
        label: 'Facturación del top 10',
        value: fmtMoneyMap(
          stats.reduce((m, s) => {
            for (const [c, v] of s.ingresos) m.set(c, (m.get(c) ?? 0) + v);
            return m;
          }, new Map<string, number>()),
        ),
      },
      { label: 'Líder', value: stats[0]?.name ?? '—' },
    ],
    tables: [
      {
        columns: [
          { key: 'rank', label: '#', align: 'right' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'rif', label: 'RIF' },
          { key: 'licencias', label: 'Licencias', align: 'right' },
          { key: 'vigentes', label: 'Vigentes', align: 'right' },
          { key: 'renovadas', label: 'Renovaciones', align: 'right' },
          { key: 'facturacion', label: 'Facturación', align: 'right' },
          { key: 'deuda', label: 'Por cobrar', align: 'right' },
          { key: 'ultima', label: 'Última venta' },
        ],
        rows: stats.map((s, i) => ({
          rank: i + 1,
          cliente: s.name,
          rif: s.rif,
          licencias: s.licencias,
          vigentes: s.vigentes,
          renovadas: s.renewedCount,
          facturacion: fmtMoneyMap(s.ingresos),
          deuda: fmtMoneyMap(s.deuda),
          ultima: fmtDate(s.lastSale),
        })),
      },
    ],
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 4. Top 10 clientes de riesgo ----------
export function reportPeoresClientes(ctx: ReportCtx, data: CoreData): ReportData {
  const stats = clientStats(data)
    .map((s) => {
      const risk =
        [...s.deuda.values()].reduce((a, b) => a + b, 0) * 3 +
        s.expiredCount * 100 +
        s.overdueCount * 150 -
        s.renewedCount * 50;
      return { ...s, risk };
    })
    .filter((s) => s.risk > 0)
    .sort((a, b) => b.risk - a.risk)
    .slice(0, 10);

  return {
    id: 'peores-clientes',
    title: 'Top 10 clientes de riesgo',
    description: 'Mayores focos de pérdida: deuda vencida, licencias caídas y baja renovación.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Clientes en riesgo', value: String(stats.length) },
      {
        label: 'Deuda total en riesgo',
        value: fmtMoneyMap(
          stats.reduce((m, s) => {
            for (const [c, v] of s.deuda) m.set(c, (m.get(c) ?? 0) + v);
            return m;
          }, new Map<string, number>()),
        ),
      },
      { label: 'Mayor riesgo', value: stats[0]?.name ?? '—' },
    ],
    tables: [
      {
        columns: [
          { key: 'rank', label: '#', align: 'right' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'rif', label: 'RIF' },
          { key: 'por_cobrar', label: 'Por cobrar', align: 'right' },
          { key: 'overdues', label: 'Vencidos', align: 'right' },
          { key: 'caidas', label: 'Lic. caídas', align: 'right' },
          { key: 'renovadas', label: 'Renovaciones', align: 'right' },
          { key: 'facturacion', label: 'Facturación histórica', align: 'right' },
        ],
        rows: stats.map((s, i) => ({
          rank: i + 1,
          cliente: s.name,
          rif: s.rif,
          por_cobrar: fmtMoneyMap(s.deuda),
          overdues: s.overdueCount,
          caidas: s.expiredCount,
          renovadas: s.renewedCount,
          facturacion: fmtMoneyMap(s.ingresos),
        })),
      },
    ],
    insights: stats.length
      ? [
          `Prioriza gestión de cobro con ${stats.slice(0, 3).map((s) => s.name).join(', ')}.`,
          'Un cliente que no renueva ni paga suele estar evaluando alternativas — contacto proactivo recomendado.',
        ]
      : ['No hay clientes con señales de riesgo.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 5. Cartera y aging ----------
export function reportCartera(ctx: ReportCtx, data: CoreData): ReportData {
  const cartera = data.licenses.filter(
    (l) => (l.payment_status === 'pending' || l.payment_status === 'overdue') && l.status !== 'revoked',
  );
  const buckets = [
    { label: 'Por vencer (no vencido)', min: -Infinity, max: 0 },
    { label: '1–30 días vencido', min: 1, max: 30 },
    { label: '31–60 días', min: 31, max: 60 },
    { label: '61–90 días', min: 61, max: 90 },
    { label: '+90 días', min: 91, max: Infinity },
  ].map((b) => ({ ...b, count: 0, money: new Map<string, number>() }));

  const detail = cartera.map((l) => {
    const dueMs = l.payment_due_at ? new Date(l.payment_due_at).getTime() : null;
    const daysOverdue = dueMs === null ? 0 : Math.floor((ctx.now.getTime() - dueMs) / 864e5);
    return { l, daysOverdue };
  });
  for (const { l, daysOverdue } of detail) {
    const b = buckets.find((x) => daysOverdue >= x.min && daysOverdue <= x.max)!;
    b.count += 1;
    if (l.amount !== null) b.money.set(l.currency, (b.money.get(l.currency) ?? 0) + Number(l.amount));
  }
  detail.sort((a, b) => b.daysOverdue - a.daysOverdue);

  return {
    id: 'cartera-aging',
    title: 'Cartera y antigüedad de cobros',
    description: 'Saldos pendientes segmentados por días de atraso.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Licencias por cobrar', value: String(cartera.length) },
      {
        label: 'Total por cobrar',
        value: fmtMoneyMap(
          sumByCurrency(cartera, (l) => ({ amount: l.amount, currency: l.currency })),
        ),
      },
      {
        label: 'Más antigua',
        value: detail[0] ? `${detail[0].daysOverdue} días` : '—',
      },
    ],
    tables: [
      {
        title: 'Antigüedad de saldos',
        columns: [
          { key: 'rango', label: 'Antigüedad' },
          { key: 'licencias', label: 'Licencias', align: 'right' },
          { key: 'monto', label: 'Monto', align: 'right' },
        ],
        rows: buckets.map((b) => ({
          rango: b.label,
          licencias: b.count,
          monto: fmtMoneyMap(b.money),
        })),
      },
      {
        title: 'Detalle (peores primero)',
        columns: [
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'vence', label: 'Vence cobro' },
          { key: 'dias', label: 'Días atraso', align: 'right' },
          { key: 'monto', label: 'Monto', align: 'right' },
        ],
        rows: detail.slice(0, 50).map(({ l, daysOverdue }) => ({
          licencia: l.license_key,
          cliente: clientName(l),
          vence: fmtDate(l.payment_due_at),
          dias: daysOverdue > 0 ? daysOverdue : '—',
          monto: money(l.amount, l.currency),
        })),
      },
    ],
    insights:
      detail.filter((d) => d.daysOverdue > 60).length > 0
        ? [
            `${detail.filter((d) => d.daysOverdue > 60).length} licencia(s) llevan más de 60 días vencidas — evaluar suspensión o gestión de cobranza formal.`,
          ]
        : ['Cartera dentro de rangos manejables.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 6. MRR estimado ----------
export function reportMrr(ctx: ReportCtx, data: CoreData): ReportData {
  const rows = data.licenses
    .filter((l) => ACTIVE_LIKE.has(l.effective_status) && l.amount !== null)
    .map((l) => ({
      l,
      monthly: (Number(l.amount) / Math.max(l.duration_days, 1)) * 30,
    }));
  const byProduct = new Map<string, { count: number; mrr: Map<string, number> }>();
  for (const { l, monthly } of rows) {
    const name = productName(l, data);
    const row = byProduct.get(name) ?? { count: 0, mrr: new Map<string, number>() };
    row.count += 1;
    row.mrr.set(l.currency, (row.mrr.get(l.currency) ?? 0) + monthly);
    byProduct.set(name, row);
  }
  const total = new Map<string, number>();
  for (const r of byProduct.values()) {
    for (const [c, v] of r.mrr) total.set(c, (total.get(c) ?? 0) + v);
  }
  const arr = new Map<string, number>();
  for (const [c, v] of total) arr.set(c, v * 12);

  return {
    id: 'mrr',
    title: 'Ingreso recurrente estimado (MRR)',
    description: 'Valor mensual normalizado de las licencias vigentes.',
    area: 'Finanzas',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'MRR total', value: fmtMoneyMap(total) },
      { label: 'ARR estimado', value: fmtMoneyMap(arr) },
      { label: 'Licencias vigentes con monto', value: String(rows.length) },
    ],
    tables: [
      {
        title: 'MRR por aplicación',
        columns: [
          { key: 'app', label: 'Aplicación' },
          { key: 'licencias', label: 'Licencias', align: 'right' },
          { key: 'mrr', label: 'MRR', align: 'right' },
        ],
        rows: [...byProduct.entries()]
          .map(([app, r]) => ({ app, licencias: r.count, mrr: fmtMoneyMap(r.mrr) }))
          .sort((a, b) => a.app.localeCompare(b.app)),
      },
      {
        title: 'Licencias vigentes con mayor aporte mensual',
        columns: [
          { key: 'licencia', label: 'Licencia' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'producto', label: 'Producto' },
          { key: 'monto', label: 'Monto licencia', align: 'right' },
          { key: 'dias', label: 'Días', align: 'right' },
          { key: 'mrr', label: 'Aporte/mes', align: 'right' },
        ],
        rows: rows
          .sort((a, b) => b.monthly - a.monthly)
          .slice(0, 30)
          .map(({ l, monthly }) => ({
            licencia: l.license_key,
            cliente: clientName(l),
            producto: productName(l, data),
            monto: money(l.amount, l.currency),
            dias: l.duration_days,
            mrr: money(monthly, l.currency),
          })),
      },
    ],
    insights: [
      'MRR = monto de licencia ÷ duración en días × 30. Licencias de mayor duración aportan menos ingreso mensual equivalente.',
      'Para crecer el MRR: más licencias activas, duraciones más cortas con renovación, o subida de precios.',
    ],
    generatedAt: ctx.now.toISOString(),
  };
}
