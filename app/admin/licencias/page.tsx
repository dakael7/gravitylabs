import Link from 'next/link';
import { createClient } from '@/app/lib/supabase/server';
import {
  STATUS_LABELS,
  STATUS_STYLES,
  fmtDate,
  fmtMoney,
  type EffectiveStatus,
  type License,
} from '../lib';


const FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Todas' },
  { value: 'pending', label: 'Pendientes de aprobación' },
  { value: 'active', label: 'Activas' },
  { value: 'expiring_soon', label: 'Por vencer' },
  { value: 'expired', label: 'Vencidas' },
  { value: 'pending_payment', label: 'Pendientes de pago' },
  { value: 'suspended', label: 'Suspendidas' },
  { value: 'revoked', label: 'Revocadas' },
  { value: 'archived', label: 'Archivadas' },
];

export default async function LicenciasPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; estado?: string }>;
}) {
  const { q = '', estado = '' } = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from('v_licenses')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(300);

  // Las archivadas no estorban: solo aparecen con el filtro "Archivadas".
  if (estado === 'archived') {
    query = query.eq('effective_status', 'archived');
  } else {
    query = query.neq('effective_status', 'archived');
    if (estado) query = query.eq('effective_status', estado);
  }
  if (q.trim()) {
    query = query.or(
      `license_key.ilike.%${q}%,client_name.ilike.%${q}%,client_rif.ilike.%${q}%`,
    );
  }

  const { data } = await query;
  const rows = (data ?? []) as License[];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="overline">Licencias</p>
          <h1 className="font-display mt-1 text-3xl font-bold text-bone">Licencias emitidas</h1>
        </div>
        <Link href="/admin/licencias/nueva" className="btn btn-primary">
          + Emitir licencia
        </Link>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <form className="flex flex-1 gap-2" action="/admin/licencias" method="get">
          {estado && <input type="hidden" name="estado" value={estado} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar por clave, cliente o RIF…"
            className="w-full max-w-sm rounded-xl border border-space-border bg-space-deep px-4 py-2.5 text-sm text-bone outline-none focus:border-indigo-primary"
          />
          <button type="submit" className="btn btn-secondary">Buscar</button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.value}
              href={`/admin/licencias?estado=${f.value}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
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
              <th className="px-4 py-3">Clave</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Vigencia</th>
              <th className="px-4 py-3">Días</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Pago</th>
              <th className="px-4 py-3">Monto</th>
              <th className="px-4 py-3">Emitida</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-muted">
                  Sin licencias{estado ? ' con ese estado' : ''}.
                </td>
              </tr>
            )}
            {rows.map((l) => {
              const days = l.days_remaining ?? null;
              return (
                <tr key={l.id} className="border-b border-space-border/50 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/admin/licencias/${l.id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                      {l.license_key}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-bone">{l.client_name}</span>
                    <span className="ml-2 text-xs text-muted">{l.client_rif}</span>
                  </td>
                  <td className="px-4 py-3 text-muted">
                    {fmtDate(l.starts_at)} → {fmtDate(l.expires_at)}
                  </td>
                  <td className="px-4 py-3 text-muted">{l.duration_days}d</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[l.effective_status as EffectiveStatus]}`}>
                      {STATUS_LABELS[l.effective_status as EffectiveStatus]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">
                    {l.payment_condition === 'cash' ? 'Contado' : 'Crédito'} · {l.payment_status}
                  </td>
                  <td className="px-4 py-3 text-muted">{fmtMoney(l.amount, l.currency)}</td>
                  <td className="px-4 py-3 text-muted">
                    {fmtDate(l.created_at)}
                    {days !== null && days <= 30 && l.effective_status !== 'revoked' && (
                      <span className="ml-1 text-amber-300">({days}d)</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
