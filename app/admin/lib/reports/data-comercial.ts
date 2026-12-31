import type { ReportData } from './types';
import {
  type CoreData,
  type ReportCtx,
  type QuoteRow,
  inRange,
  periodLabel,
  money,
  fmtMoneyMap,
  num,
  pct,
  fmtDate,
  monthKey,
  monthLabel,
} from './ctx';

// ============================================================
// COMERCIAL — embudo, conversión, pipeline
// ============================================================

const QUOTE_STATUS_LABEL: Record<string, string> = {
  draft: 'Borrador',
  sent: 'Enviada',
  won: 'Ganada',
  lost: 'Perdida',
};

function quoteClientName(q: QuoteRow, data: CoreData): string {
  if (q.client_id) {
    const c = data.clients.find((x) => x.id === q.client_id);
    if (c) return c.name;
  }
  return q.prospect_name ?? '—';
}

function quoteProductNames(q: QuoteRow, data: CoreData): string {
  const items = data.quoteItems.filter((i) => i.quote_id === q.id);
  if (!items.length) return '—';
  return items
    .map((i) => {
      const p = i.product_id ? data.products.find((x) => x.id === i.product_id) : null;
      return p?.name ?? i.description;
    })
    .slice(0, 3)
    .join(', ');
}

// ---------- 7. Embudo de cotizaciones ----------
export function reportEmbudo(ctx: ReportCtx, data: CoreData): ReportData {
  const quotes = data.quotes.filter((q) => inRange(q.created_at, ctx));
  const groups = new Map<string, { count: number; money: Map<string, number> }>();
  for (const q of quotes) {
    const g = groups.get(q.status) ?? { count: 0, money: new Map<string, number>() };
    g.count += 1;
    g.money.set(q.currency, (g.money.get(q.currency) ?? 0) + Number(q.total ?? 0));
    groups.set(q.status, g);
  }
  const order = ['draft', 'sent', 'won', 'lost'];
  const total = quotes.length;

  const insights: string[] = [];
  const sent = groups.get('sent')?.count ?? 0;
  const won = groups.get('won')?.count ?? 0;
  const decided = (groups.get('won')?.count ?? 0) + (groups.get('lost')?.count ?? 0);
  if (decided > 0) {
    insights.push(`Tasa de cierre histórica: ${pct(won, decided)} de cotizaciones decididas.`);
  }
  if (sent > total * 0.4 && total > 5) {
    insights.push('Muchos borradores sin enviar — el equipo comercial puede estar sub-utilizando el cotizador.');
  }

  return {
    id: 'embudo-cotizaciones',
    title: 'Embudo de cotizaciones',
    description: 'Distribución del pipeline por estado.',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Cotizaciones', value: String(total) },
      { label: 'Enviadas (pipeline)', value: String(sent) },
      { label: 'Ganadas', value: String(won) },
      { label: 'Valor pipeline', value: fmtMoneyMap(groups.get('sent')?.money ?? new Map()) },
    ],
    tables: [
      {
        columns: [
          { key: 'estado', label: 'Estado' },
          { key: 'n', label: 'Cantidad', align: 'right' },
          { key: 'pct', label: '% del total', align: 'right' },
          { key: 'monto', label: 'Monto total', align: 'right' },
        ],
        rows: order
          .filter((s) => groups.has(s))
          .map((s) => {
            const g = groups.get(s)!;
            return {
              estado: QUOTE_STATUS_LABEL[s] ?? s,
              n: g.count,
              pct: pct(g.count, total),
              monto: fmtMoneyMap(g.money),
            };
          }),
      },
    ],
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 8. Conversión de cotizaciones ----------
export function reportConversion(ctx: ReportCtx, data: CoreData): ReportData {
  const quotes = data.quotes.filter((q) => inRange(q.created_at, ctx));
  const won = quotes.filter((q) => q.status === 'won');
  const lost = quotes.filter((q) => q.status === 'lost');
  const decided = won.length + lost.length;

  const cycleDays = won
    .map((q) => {
      const t0 = new Date(q.created_at).getTime();
      const t1 = q.closed_at ? new Date(q.closed_at).getTime() : new Date(q.created_at).getTime();
      return (t1 - t0) / 864e5;
    })
    .filter((d) => d >= 0);
  const avgCycle = cycleDays.length ? cycleDays.reduce((a, b) => a + b, 0) / cycleDays.length : null;

  const reasons = new Map<string, number>();
  for (const q of lost) {
    const r = q.close_reason?.trim() || 'Sin motivo';
    reasons.set(r, (reasons.get(r) ?? 0) + 1);
  }

  // Conversión por mes
  const byMonth = new Map<string, { total: number; won: number; lost: number }>();
  for (const q of quotes) {
    const k = q.created_at.slice(0, 7);
    const b = byMonth.get(k) ?? { total: 0, won: 0, lost: 0 };
    b.total += 1;
    if (q.status === 'won') b.won += 1;
    if (q.status === 'lost') b.lost += 1;
    byMonth.set(k, b);
  }

  const insights: string[] = [];
  if (avgCycle !== null) {
    insights.push(`Ciclo promedio de cierre: ${avgCycle.toFixed(1)} días desde emisión hasta cierre.`);
  }
  const topReason = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topReason) {
    insights.push(`Motivo de pérdida más frecuente: "${topReason[0]}" (${topReason[1]} caso(s)).`);
  }
  if (decided > 0 && won.length / decided < 0.3) {
    insights.push('Conversión baja (<30%): revisar precios, competencia o calidad de prospectos.');
  }

  return {
    id: 'conversion-cotizaciones',
    title: 'Conversión de cotizaciones',
    description: 'Tasa de cierre, ciclo de venta y motivos de pérdida.',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Cotizaciones', value: String(quotes.length) },
      { label: 'Decididas', value: String(decided) },
      { label: 'Tasa de cierre', value: pct(won.length, decided) },
      { label: 'Ciclo promedio', value: avgCycle === null ? '—' : `${avgCycle.toFixed(1)} días` },
    ],
    tables: [
      {
        title: 'Conversión por mes de emisión',
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'total', label: 'Emitidas', align: 'right' },
          { key: 'ganadas', label: 'Ganadas', align: 'right' },
          { key: 'perdidas', label: 'Perdidas', align: 'right' },
          { key: 'conversion', label: 'Conversión', align: 'right' },
        ],
        rows: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, b]) => ({
            mes: k,
            total: b.total,
            ganadas: b.won,
            perdidas: b.lost,
            conversion: pct(b.won, b.won + b.lost),
          })),
      },
      {
        title: 'Motivos de pérdida',
        columns: [
          { key: 'motivo', label: 'Motivo' },
          { key: 'n', label: 'Ocasiones', align: 'right' },
        ],
        rows: [...reasons.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([motivo, n]) => ({ motivo, n })),
      },
      {
        title: 'Cotizaciones ganadas (detalle)',
        columns: [
          { key: 'num', label: 'N°' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'producto', label: 'Producto' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'emitida', label: 'Emitida' },
          { key: 'cerrada', label: 'Cerrada' },
        ],
        rows: won.slice(0, 50).map((q) => ({
          num: q.quote_number,
          cliente: quoteClientName(q, data),
          producto: quoteProductNames(q, data),
          total: money(q.total, q.currency),
          emitida: fmtDate(q.created_at),
          cerrada: fmtDate(q.closed_at),
        })),
      },
    ],
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 9. Cotizado vs vendido ----------
export function reportCotizadoVsVendido(ctx: ReportCtx, data: CoreData): ReportData {
  const quotes = data.quotes.filter((q) => inRange(q.created_at, ctx));
  const licenses = data.licenses.filter((l) => inRange(l.created_at, ctx));

  const quoted = new Map<string, { qty: number; amount: Map<string, number>; quotes: number }>();
  for (const item of data.quoteItems) {
    const q = quotes.find((x) => x.id === item.quote_id);
    if (!q) continue;
    const name = item.product_id
      ? data.products.find((p) => p.id === item.product_id)?.name ?? item.description
      : item.description;
    const row = quoted.get(name) ?? { qty: 0, amount: new Map<string, number>(), quotes: 0 };
    row.qty += Number(item.quantity);
    row.amount.set(q.currency, (row.amount.get(q.currency) ?? 0) + Number(item.quantity) * Number(item.unit_price));
    quoted.set(name, row);
  }
  // contar cotizaciones únicas por producto
  const qByProduct = new Map<string, Set<string>>();
  for (const item of data.quoteItems) {
    const q = quotes.find((x) => x.id === item.quote_id);
    if (!q) continue;
    const name = item.product_id
      ? data.products.find((p) => p.id === item.product_id)?.name ?? item.description
      : item.description;
    const set = qByProduct.get(name) ?? new Set<string>();
    set.add(q.id);
    qByProduct.set(name, set);
  }
  for (const [name, row] of quoted) row.quotes = qByProduct.get(name)?.size ?? 0;

  const sold = new Map<string, { count: number; amount: Map<string, number> }>();
  for (const l of licenses) {
    const name = l.product_name ?? data.products.find((p) => p.id === l.product_id)?.name ?? l.product ?? 'Sin producto';
    const row = sold.get(name) ?? { count: 0, amount: new Map<string, number>() };
    row.count += 1;
    if (l.amount !== null) row.amount.set(l.currency, (row.amount.get(l.currency) ?? 0) + Number(l.amount));
    sold.set(name, row);
  }

  const names = new Set([...quoted.keys(), ...sold.keys()]);
  const rows = [...names].map((name) => ({
    producto: name,
    cotizado_n: quoted.get(name)?.quotes ?? 0,
    cotizado_qty: num(quoted.get(name)?.qty ?? 0),
    cotizado_monto: fmtMoneyMap(quoted.get(name)?.amount ?? new Map()),
    vendido_n: sold.get(name)?.count ?? 0,
    vendido_monto: fmtMoneyMap(sold.get(name)?.amount ?? new Map()),
  })).sort((a, b) => b.vendido_n - a.vendido_n || b.cotizado_n - a.cotizado_n);

  const insights: string[] = [];
  const onlyQuoted = rows.filter((r) => r.vendido_n === 0 && r.cotizado_n > 0);
  if (onlyQuoted.length) {
    insights.push(`${onlyQuoted.length} producto(s) se cotizaron pero no se vendieron: ${onlyQuoted.map((r) => r.producto).join(', ')}.`);
  }
  const bestSeller = rows.find((r) => r.vendido_n > 0);
  if (bestSeller) {
    insights.push(`${bestSeller.producto} es el más vendido (${bestSeller.vendido_n} licencias) con ${bestSeller.cotizado_n} cotización(es) previa(s).`);
  }

  return {
    id: 'cotizado-vs-vendido',
    title: 'Lo cotizado vs lo vendido',
    description: 'Demanda comercial (cotizaciones) comparada con conversión real (licencias).',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Productos en análisis', value: String(rows.length) },
      { label: 'Cotizaciones', value: String(quotes.length) },
      { label: 'Licencias vendidas', value: String(licenses.length) },
    ],
    tables: [
      {
        columns: [
          { key: 'producto', label: 'Producto' },
          { key: 'cotizado_n', label: 'Cotizaciones', align: 'right' },
          { key: 'cotizado_qty', label: 'Cant. cotizada', align: 'right' },
          { key: 'cotizado_monto', label: 'Monto cotizado', align: 'right' },
          { key: 'vendido_n', label: 'Licencias', align: 'right' },
          { key: 'vendido_monto', label: 'Monto vendido', align: 'right' },
        ],
        rows,
      },
    ],
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 10. Clientes nuevos ----------
export function reportClientesNuevos(ctx: ReportCtx, data: CoreData): ReportData {
  const clients = data.clients.filter((c) => inRange(c.created_at, ctx));
  const byMonth = new Map<string, number>();
  for (const c of clients) {
    const k = c.created_at.slice(0, 7);
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
  }
  // ¿convirtieron? (tienen licencia)
  const withLicense = new Set(data.licenses.map((l) => l.client_id));
  const converted = clients.filter((c) => withLicense.has(c.id)).length;

  return {
    id: 'clientes-nuevos',
    title: 'Clientes nuevos por período',
    description: 'Altas de clientes y cuántos ya convirtieron en licencias.',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Clientes nuevos', value: String(clients.length) },
      { label: 'Con licencia', value: String(converted) },
      { label: 'Conversión alta→venta', value: pct(converted, clients.length) },
    ],
    tables: [
      {
        title: 'Altas por mes',
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'nuevos', label: 'Nuevos', align: 'right' },
        ],
        rows: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([mes, n]) => ({ mes, nuevos: n })),
      },
      {
        title: 'Detalle de altas',
        columns: [
          { key: 'cliente', label: 'Cliente' },
          { key: 'rif', label: 'RIF' },
          { key: 'email', label: 'Email' },
          { key: 'alta', label: 'Fecha alta' },
          { key: 'licencias', label: 'Licencias', align: 'right' },
        ],
        rows: clients
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 100)
          .map((c) => ({
            cliente: c.name,
            rif: c.rif,
            email: c.email ?? '—',
            alta: fmtDate(c.created_at),
            licencias: data.licenses.filter((l) => l.client_id === c.id).length,
          })),
      },
    ],
    insights:
      clients.length > 0
        ? [`${converted} de ${clients.length} clientes nuevos (${pct(converted, clients.length)}) ya tienen al menos una licencia.`]
        : ['Sin altas de clientes en el período.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 11. Cotizaciones por vencer / estancadas ----------
export function reportCotizacionesPorVencer(ctx: ReportCtx, data: CoreData): ReportData {
  const now = ctx.now.getTime();
  const sent = data.quotes.filter((q) => q.status === 'sent');
  const drafts = data.quotes.filter((q) => q.status === 'draft');
  const expiring = sent
    .map((q) => ({ q, days: Math.ceil((new Date(q.valid_until).getTime() - now) / 864e5) }))
    .filter((x) => x.days <= 7)
    .sort((a, b) => a.days - b.days);
  const staleDrafts = drafts
    .map((q) => ({ q, days: Math.floor((now - new Date(q.created_at).getTime()) / 864e5) }))
    .filter((x) => x.days >= 7)
    .sort((a, b) => b.days - a.days);

  return {
    id: 'cotizaciones-por-vencer',
    title: 'Cotizaciones por vencer y estancadas',
    description: 'Pipeline que requiere acción comercial inmediata.',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Enviadas vigentes', value: String(sent.length) },
      { label: 'Por vencer (≤7d)', value: String(expiring.length) },
      { label: 'Borradores estancados', value: String(staleDrafts.length) },
    ],
    tables: [
      {
        title: 'Enviadas próximas a vencer',
        columns: [
          { key: 'num', label: 'N°' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'vence', label: 'Vence', align: 'right' },
          { key: 'dias', label: 'Días', align: 'right' },
        ],
        rows: expiring.map(({ q, days }) => ({
          num: q.quote_number,
          cliente: quoteClientName(q, data),
          total: money(q.total, q.currency),
          vence: fmtDate(q.valid_until),
          dias: days,
        })),
      },
      {
        title: 'Borradores sin enviar (≥7 días)',
        columns: [
          { key: 'num', label: 'N°' },
          { key: 'cliente', label: 'Cliente' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'creada', label: 'Creada' },
          { key: 'dias', label: 'Días', align: 'right' },
        ],
        rows: staleDrafts.slice(0, 50).map(({ q, days }) => ({
          num: q.quote_number,
          cliente: quoteClientName(q, data),
          total: money(q.total, q.currency),
          creada: fmtDate(q.created_at),
          dias: days,
        })),
      },
    ],
    insights:
      expiring.length + staleDrafts.length > 0
        ? ['Acción sugerida: recordar cotizaciones por vencer y cerrar o descartar borradores viejos.']
        : ['Pipeline comercial sin urgencias.'],
    generatedAt: ctx.now.toISOString(),
  };
}

// ---------- 12. Descargas públicas ----------
export function reportDescargasPublicas(ctx: ReportCtx, data: CoreData): ReportData {
  const events = data.downloadEvents.filter((e) => inRange(e.created_at, ctx));
  const byApp = new Map<string, { total: number; last: string }>();
  const byPlatform = new Map<string, number>();
  const byMonth = new Map<string, number>();
  for (const e of events) {
    const a = byApp.get(e.app_slug) ?? { total: 0, last: e.created_at };
    a.total += 1;
    if (e.created_at > a.last) a.last = e.created_at;
    byApp.set(e.app_slug, a);
    const p = e.platform ?? 'desconocida';
    byPlatform.set(p, (byPlatform.get(p) ?? 0) + 1);
    const m = monthKey(e.created_at);
    byMonth.set(m, (byMonth.get(m) ?? 0) + 1);
  }
  const appName = (slug: string) =>
    data.downloadApps.find((a) => a.slug === slug || a.id === slug)?.name ?? slug;

  const since24 = ctx.now.getTime() - 864e5;
  const last24 = events.filter((e) => new Date(e.created_at).getTime() >= since24).length;

  const insights: string[] = [];
  if (!events.length) {
    insights.push('Sin descargas registradas en el período — el tracking empezó recientemente.');
  } else {
    const top = [...byApp.entries()].sort((a, b) => b[1].total - a[1].total)[0];
    if (top) insights.push(`App más descargada: ${appName(top[0])} con ${top[1].total} descarga(s).`);
  }

  return {
    id: 'descargas-publicas',
    title: 'Descargas públicas del catálogo',
    description: 'Clicks en "Descargar" de la landing por app, plataforma y período.',
    area: 'Comercial',
    periodLabel: periodLabel(ctx),
    kpis: [
      { label: 'Descargas', value: String(events.length) },
      { label: 'Últimas 24h', value: String(last24) },
      { label: 'Apps con descargas', value: String(byApp.size) },
    ],
    tables: [
      {
        title: 'Por aplicación',
        columns: [
          { key: 'app', label: 'Aplicación' },
          { key: 'n', label: 'Descargas', align: 'right' },
          { key: 'pct', label: '%', align: 'right' },
          { key: 'ultima', label: 'Última' },
        ],
        rows: [...byApp.entries()]
          .sort((a, b) => b[1].total - a[1].total)
          .map(([slug, v]) => ({
            app: appName(slug),
            n: v.total,
            pct: pct(v.total, events.length),
            ultima: fmtDate(v.last),
          })),
      },
      {
        title: 'Por plataforma',
        columns: [
          { key: 'plataforma', label: 'Plataforma' },
          { key: 'n', label: 'Descargas', align: 'right' },
          { key: 'pct', label: '%', align: 'right' },
        ],
        rows: [...byPlatform.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([plataforma, n]) => ({ plataforma, n, pct: pct(n, events.length) })),
      },
      {
        title: 'Por mes',
        columns: [
          { key: 'mes', label: 'Mes' },
          { key: 'n', label: 'Descargas', align: 'right' },
        ],
        rows: [...byMonth.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, n]) => ({ mes: monthLabel(k), n })),
      },
    ],
    insights,
    generatedAt: ctx.now.toISOString(),
  };
}
