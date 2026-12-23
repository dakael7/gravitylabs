import Link from 'next/link';
import { createClient } from '@/app/lib/supabase/server';
import {
  QUOTE_STATUS_LABELS,
  QUOTE_STATUS_STYLES,
  fmtDate,
  fmtMoney,
  type Quote,
  type QuoteEffectiveStatus,
} from '../lib';

const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Todas' },
  { value: 'draft', label: 'Borradores' },
  { value: 'sent', label: 'Enviadas' },
  { value: 'expiring_soon', label: 'Por vencer' },
  { value: 'expired', label: 'Vencidas' },
  { value: 'won', label: 'Ganadas' },
  { value: 'lost', label: 'Perdidas' },
];

export default async function CotizacionesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; estado?: string }>;
}) {
  const { q = '', estado = '' } = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from('v_quotes')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300);

  if (estado) query = query.eq('effective_status', estado);
  if (q.trim()) {
    query = query.or(
      `quote_number.ilike.%${q}%,client_name.ilike.%${q}%,client_rif.ilike.%${q}%,prospect_name.ilike.%${q}%`,
    );
  }

  const { data } = await query;
  const rows = (data ?? []) as Quote[];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="overline">Ventas</p>
          <h1 className="font-display mt-1 text-3xl font-bold text-bone">Cotizaciones</h1>
        </div>
        <Link href="/admin/cotizaciones/nueva" className="btn btn-primary">
          + Nueva cotización
        </Link>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <form className="flex flex-1 gap-2" action="/admin/cotizaciones" method="get">
          {estado && <input type="hidden" name="estado" value={estado} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar por Nº, cliente o prospecto…"
            className="w-full max-w-sm rounded-xl border border-space-border bg-space-deep px-4 py-2.5 text-sm text-bone outline-none focus:border-indigo-primary"
          />
          <button type="submit" className="btn btn-secondary">Buscar</button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.value}
              href={`/admin/cotizaciones?estado=${f.value}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
              className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                estado === f.value
                  ? 'border-indigo-primary bg-indigo-primary/20 text-bone'
                  : 'border-space-border text-muted hover:text-bone'
              }`}
            >
              {f.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3">Cotización</th>
              <th className="px-4 py-3">Cliente / Prospecto</th>
              <th className="px-4 py-3">Emitida</th>
              <th className="px-4 py-3">Válida hasta</th>
              <th className="px-4 py-3">Días</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Sin cotizaciones{estado ? ' con ese estado' : ''}. Crea la primera.
                </td>
              </tr>
            )}
            {rows.map((c) => {
              const eff = (c.effective_status ?? 'draft') as QuoteEffectiveStatus;
              return (
                <tr key={c.id} className="border-b border-space-border/50 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/admin/cotizaciones/${c.id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                      {c.quote_number}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-bone">{c.client_name ?? c.prospect_name ?? '—'}</span>
                    <span className="ml-2 text-xs text-muted">{c.client_rif ?? c.prospect_rif ?? ''}</span>
                  </td>
                  <td className="px-4 py-3 text-muted">{fmtDate(c.issued_at)}</td>
                  <td className="px-4 py-3 text-muted">{fmtDate(c.valid_until)}</td>
                  <td className="px-4 py-3 text-muted">{c.days_to_expiry ?? '—'}d</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${QUOTE_STATUS_STYLES[eff]}`}>
                      {QUOTE_STATUS_LABELS[eff]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">{fmtMoney(Number(c.total), c.currency)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
