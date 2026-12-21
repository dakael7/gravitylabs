import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import {
  fmtDate,
  fmtMoney,
  STATUS_LABELS,
  STATUS_STYLES,
  type EffectiveStatus,
  type License,
} from '../lib';

// Reportes de ventas y gestión (solo administradores)

const REPORTS = [
  { id: 'ventas', label: 'Ventas por período' },
  { id: 'productos', label: 'Ventas por producto' },
  { id: 'clientes', label: 'Top clientes' },
  { id: 'estado', label: 'Estado de licencias' },
  { id: 'cartera', label: 'Cartera y cobros' },
] as const;

type ReportId = (typeof REPORTS)[number]['id'];

const th = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted';
const td = 'px-4 py-3 text-sm';

function addMoney(map: Map<string, number>, amount: number | null, currency: string) {
  if (amount === null || amount === undefined) return;
  map.set(currency, (map.get(currency) ?? 0) + Number(amount));
}

function fmtMoneyMap(map: Map<string, number>) {
  if (map.size === 0) return '—';
  return [...map.entries()].map(([c, s]) => fmtMoney(s, c)).join('  ·  ');
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function monthKey(iso: string) {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<{ r?: string }>;
}) {
  const { r = 'ventas' } = await searchParams;
  const reporte = (REPORTS.some((x) => x.id === r) ? r : 'ventas') as ReportId;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: me } = await supabase.from('operators').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin') {
    return (
      <div className="glass-card max-w-lg p-8 text-center">
        <h1 className="font-display text-xl font-bold text-bone">Acceso restringido</h1>
        <p className="mt-2 text-sm text-muted">Los reportes de ventas están disponibles solo para administradores.</p>
      </div>
    );
  }

  const [{ data: licData }, { data: nowData }] = await Promise.all([
    supabase
      .from('v_licenses')
      .select(
        'id, license_key, client_id, client_name, client_rif, product, product_name, ' +
        'amount, currency, created_at, starts_at, expires_at, payment_condition, ' +
        'payment_status, payment_due_at, status, effective_status, days_remaining',
      )
      .order('created_at', { ascending: false })
      .limit(5000),
    supabase.rpc('db_now'),
  ]);

  const licenses = (licData ?? []) as unknown as License[];
  const nowMs = new Date(String(nowData)).getTime();

  // ---------- Reporte 1: ventas por período (12 meses) ----------
  function ReporteVentas() {
    const now = new Date(nowMs);
    const buckets: { key: string; count: number; money: Map<string, number> }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      buckets.push({
        key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
        count: 0,
        money: new Map(),
      });
    }
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    let totalCount = 0;
    const totalMoney = new Map<string, number>();
    for (const l of licenses) {
      const i = idx.get(monthKey(l.created_at));
      if (i === undefined) continue;
      buckets[i].count += 1;
      addMoney(buckets[i].money, l.amount, l.currency);
      totalCount += 1;
      addMoney(totalMoney, l.amount, l.currency);
    }
    return (
      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="border-b border-space-border">
              <th className={th}>Mes</th>
              <th className={`${th} text-right`}>Licencias emitidas</th>
              <th className={`${th} text-right`}>Facturación</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.key} className="border-b border-space-border/50 last:border-0">
                <td className={`${td} text-bone`}>{monthLabel(b.key)}</td>
                <td className={`${td} text-right text-muted`}>{b.count}</td>
                <td className={`${td} text-right text-bone`}>{fmtMoneyMap(b.money)}</td>
              </tr>
            ))}
            <tr className="bg-white/[0.02]">
              <td className={`${td} font-semibold text-bone`}>Total 12 meses</td>
              <td className={`${td} text-right font-semibold text-bone`}>{totalCount}</td>
              <td className={`${td} text-right font-semibold text-bone`}>{fmtMoneyMap(totalMoney)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  // ---------- Reporte 2: ventas por producto ----------
  function ReporteProductos() {
    const map = new Map<string, { count: number; active: number; money: Map<string, number> }>();
    for (const l of licenses) {
      const name = l.product_name ?? l.product ?? 'Sin producto';
      const row = map.get(name) ?? { count: 0, active: 0, money: new Map<string, number>() };
      row.count += 1;
      if (l.effective_status === 'active' || l.effective_status === 'expiring_soon') row.active += 1;
      addMoney(row.money, l.amount, l.currency);
      map.set(name, row);
    }
    const rows = [...map.entries()].sort((a, b) => b[1].count - a[1].count);
    return (
      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[560px]">
          <thead>
            <tr className="border-b border-space-border">
              <th className={th}>Producto</th>
              <th className={`${th} text-right`}>Licencias</th>
              <th className={`${th} text-right`}>Vigentes</th>
              <th className={`${th} text-right`}>Facturación</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={4} className={`${td} text-center text-muted`}>Sin datos.</td></tr>
            )}
            {rows.map(([name, r]) => (
              <tr key={name} className="border-b border-space-border/50 last:border-0">
                <td className={`${td} font-medium text-bone`}>{name}</td>
                <td className={`${td} text-right text-muted`}>{r.count}</td>
                <td className={`${td} text-right text-emerald-300`}>{r.active}</td>
                <td className={`${td} text-right text-bone`}>{fmtMoneyMap(r.money)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // ---------- Reporte 3: top clientes ----------
  function ReporteClientes() {
    const map = new Map<string, {
      name: string; rif: string; count: number; active: number;
      money: Map<string, number>; last: string;
    }>();
    for (const l of licenses) {
      const key = l.client_id;
      const row = map.get(key) ?? {
        name: l.client_name ?? '—', rif: l.client_rif ?? '—',
        count: 0, active: 0, money: new Map<string, number>(), last: '',
      };
      row.count += 1;
      if (l.effective_status === 'active' || l.effective_status === 'expiring_soon') row.active += 1;
      addMoney(row.money, l.amount, l.currency);
      if (l.created_at > row.last) row.last = l.created_at;
      map.set(key, row);
    }
    const rows = [...map.values()].sort((a, b) => b.count - a.count).slice(0, 25);
    return (
      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr className="border-b border-space-border">
              <th className={th}>Cliente</th>
              <th className={th}>RIF</th>
              <th className={`${th} text-right`}>Licencias</th>
              <th className={`${th} text-right`}>Vigentes</th>
              <th className={`${th} text-right`}>Facturación</th>
              <th className={`${th} text-right`}>Última</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={6} className={`${td} text-center text-muted`}>Sin datos.</td></tr>
            )}
            {rows.map((c) => (
              <tr key={c.rif + c.name} className="border-b border-space-border/50 last:border-0">
                <td className={`${td} font-medium text-bone`}>{c.name}</td>
                <td className={`${td} font-mono text-xs text-muted`}>{c.rif}</td>
                <td className={`${td} text-right text-muted`}>{c.count}</td>
                <td className={`${td} text-right text-emerald-300`}>{c.active}</td>
                <td className={`${td} text-right text-bone`}>{fmtMoneyMap(c.money)}</td>
                <td className={`${td} text-right text-muted`}>{fmtDate(c.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // ---------- Reporte 4: estado de licencias ----------
  function ReporteEstado() {
    const order: EffectiveStatus[] = [
      'active', 'expiring_soon', 'pending_payment', 'pending',
      'expired', 'suspended', 'revoked',
    ];
    const counts = new Map<EffectiveStatus, number>();
    const riskMoney = new Map<string, number>();
    const vigenteMoney = new Map<string, number>();
    for (const l of licenses) {
      const s = l.effective_status;
      counts.set(s, (counts.get(s) ?? 0) + 1);
      if (s === 'expired' || s === 'pending_payment' || s === 'suspended') {
        addMoney(riskMoney, l.amount, l.currency);
      }
      if (s === 'active' || s === 'expiring_soon') {
        addMoney(vigenteMoney, l.amount, l.currency);
      }
    }
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="glass-card overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-space-border">
                <th className={th}>Estado</th>
                <th className={`${th} text-right`}>Licencias</th>
              </tr>
            </thead>
            <tbody>
              {order.map((s) => (
                <tr key={s} className="border-b border-space-border/50 last:border-0">
                  <td className={td}>
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[s]}`}>
                      {STATUS_LABELS[s]}
                    </span>
                  </td>
                  <td className={`${td} text-right font-medium text-bone`}>{counts.get(s) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="space-y-4">
          <div className="glass-card p-5">
            <p className="overline mb-1">Facturación vigente</p>
            <p className="font-display text-2xl font-bold text-emerald-300">{fmtMoneyMap(vigenteMoney)}</p>
            <p className="mt-1 text-xs text-muted">Suma de montos de licencias activas y por vencer.</p>
          </div>
          <div className="glass-card p-5">
            <p className="overline mb-1">En riesgo / por cobrar</p>
            <p className="font-display text-2xl font-bold text-amber-300">{fmtMoneyMap(riskMoney)}</p>
            <p className="mt-1 text-xs text-muted">Montos de licencias vencidas, pendientes de pago o suspendidas.</p>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Reporte 5: cartera y cobros (aging) ----------
  function ReporteCartera() {
    const cartera = licenses.filter(
      (l) => (l.payment_status === 'pending' || l.payment_status === 'overdue') && l.status !== 'revoked',
    );
    const buckets: { label: string; min: number; max: number; count: number; money: Map<string, number> }[] = [
      { label: 'Por vencer', min: -Infinity, max: 0, count: 0, money: new Map() },
      { label: '1–30 días', min: 1, max: 30, count: 0, money: new Map() },
      { label: '31–60 días', min: 31, max: 60, count: 0, money: new Map() },
      { label: '61–90 días', min: 61, max: 90, count: 0, money: new Map() },
      { label: '+90 días', min: 91, max: Infinity, count: 0, money: new Map() },
    ];
    const detail = cartera
      .map((l) => {
        const dueMs = l.payment_due_at ? new Date(l.payment_due_at).getTime() : null;
        const daysOverdue = dueMs === null ? 0 : Math.floor((nowMs - dueMs) / 86_400_000);
        return { l, daysOverdue };
      })
      .sort((a, b) => b.daysOverdue - a.daysOverdue);

    for (const { l, daysOverdue } of detail) {
      const b = buckets.find((x) => daysOverdue >= x.min && daysOverdue <= x.max)!;
      b.count += 1;
      addMoney(b.money, l.amount, l.currency);
    }

    const totalMoney = new Map<string, number>();
    for (const b of buckets) for (const [c, s] of b.money) totalMoney.set(c, (totalMoney.get(c) ?? 0) + s);

    return (
      <div className="space-y-4">
        <div className="glass-card p-5">
          <p className="overline mb-1">Total por cobrar</p>
          <p className="font-display text-2xl font-bold text-amber-300">{fmtMoneyMap(totalMoney)}</p>
          <p className="mt-1 text-xs text-muted">{cartera.length} licencias pendientes u overdue.</p>
        </div>
        <div className="glass-card overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr className="border-b border-space-border">
                <th className={th}>Antigüedad</th>
                <th className={`${th} text-right`}>Licencias</th>
                <th className={`${th} text-right`}>Monto</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.label} className="border-b border-space-border/50 last:border-0">
                  <td className={`${td} text-bone`}>{b.label}</td>
                  <td className={`${td} text-right text-muted`}>{b.count}</td>
                  <td className={`${td} text-right text-bone`}>{fmtMoneyMap(b.money)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="glass-card overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead>
              <tr className="border-b border-space-border">
                <th className={th}>Licencia</th>
                <th className={th}>Cliente</th>
                <th className={th}>Vence cobro</th>
                <th className={`${th} text-right`}>Días vencida</th>
                <th className={`${th} text-right`}>Monto</th>
              </tr>
            </thead>
            <tbody>
              {detail.length === 0 && (
                <tr><td colSpan={5} className={`${td} text-center text-muted`}>Sin cartera pendiente.</td></tr>
              )}
              {detail.slice(0, 30).map(({ l, daysOverdue }) => (
                <tr key={l.id} className="border-b border-space-border/50 last:border-0">
                  <td className={`${td} font-mono text-xs text-indigo-bright`}>{l.license_key}</td>
                  <td className={td}>
                    <p className="text-bone">{l.client_name}</p>
                    <p className="text-xs text-muted">{l.client_rif}</p>
                  </td>
                  <td className={`${td} text-muted`}>{fmtDate(l.payment_due_at)}</td>
                  <td className={`${td} text-right ${daysOverdue > 0 ? 'text-red-300' : 'text-muted'}`}>
                    {daysOverdue > 0 ? daysOverdue : '—'}
                  </td>
                  <td className={`${td} text-right text-bone`}>{fmtMoney(l.amount, l.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const CONTENT: Record<ReportId, () => React.ReactNode> = {
    ventas: ReporteVentas,
    productos: ReporteProductos,
    clientes: ReporteClientes,
    estado: ReporteEstado,
    cartera: ReporteCartera,
  };
  const Active = CONTENT[reporte];

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Gestión</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Reportes de ventas</h1>
        <p className="mt-1 text-sm text-muted">
          Indicadores esenciales de facturación, productos, clientes y cartera.
        </p>
      </header>

      <nav className="flex flex-wrap gap-2">
        {REPORTS.map((x) => (
          <Link
            key={x.id}
            href={`/admin/reportes?r=${x.id}`}
            className={`rounded-full border px-4 py-1.5 text-xs transition-colors ${
              reporte === x.id
                ? 'border-indigo-primary bg-indigo-primary/20 text-bone'
                : 'border-space-border text-muted hover:text-bone'
            }`}
          >
            {x.label}
          </Link>
        ))}
      </nav>

      <Active />
    </div>
  );
}
