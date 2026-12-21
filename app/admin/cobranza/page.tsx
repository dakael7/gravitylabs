import Link from 'next/link';
import { createClient } from '@/app/lib/supabase/server';
import { markOverduePayments } from '../actions';
import {
  STATUS_LABELS,
  STATUS_STYLES,
  fmtDate,
  fmtMoney,
  type License,
} from '../lib';


export default async function CobranzaPage() {
  const supabase = await createClient();

  // Marcar vencidos pendientes como overdue (idempotente)
  await supabase
    .from('licenses')
    .update({ payment_status: 'overdue' })
    .eq('payment_status', 'pending')
    .lt('payment_due_at', new Date().toISOString());

  const { data } = await supabase
    .from('v_licenses')
    .select('*')
    .or('payment_status.in.(pending,overdue),effective_status.in.(expiring_soon,expired)')
    .order('payment_due_at', { ascending: true, nullsFirst: false })
    .limit(300);

  const rows = (data ?? []) as License[];
  const creditPending = rows.filter(
    (l) => l.payment_status === 'pending' || l.payment_status === 'overdue',
  );
  const totalPending = creditPending.reduce((a, l) => a + Number(l.amount ?? 0), 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="overline">Alertas / Cobranza</p>
          <h1 className="font-display mt-1 text-3xl font-bold text-bone">Créditos y vencimientos</h1>
        </div>
        <form
          action={async () => {
            'use server';
            await markOverduePayments();
          }}
        >
          <button type="submit" className="btn btn-secondary !text-xs">
            Recalcular vencidos
          </button>
        </form>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Créditos pendientes', value: creditPending.filter((l) => l.payment_status === 'pending').length },
          { label: 'Créditos vencidos', value: creditPending.filter((l) => l.payment_status === 'overdue').length },
          { label: 'Monto por cobrar', value: fmtMoney(totalPending) },
          {
            label: 'Licencias por vencer',
            value: rows.filter((l) => l.effective_status === 'expiring_soon').length,
          },
        ].map((s) => (
          <div key={s.label} className="glass-card p-4">
            <p className="text-2xl font-bold text-bone">{s.value}</p>
            <p className="mt-1 text-xs text-muted">{s.label}</p>
          </div>
        ))}
      </section>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3">Licencia</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Vence licencia</th>
              <th className="px-4 py-3">Vence cobro</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Cobro</th>
              <th className="px-4 py-3">Monto</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  Nada pendiente de cobro ni por vencer.
                </td>
              </tr>
            )}
            {rows.map((l) => (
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
                <td className="px-4 py-3 text-muted">{fmtDate(l.expires_at)}</td>
                <td className="px-4 py-3 text-muted">{fmtDate(l.payment_due_at)}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[l.effective_status]}`}>
                    {STATUS_LABELS[l.effective_status]}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-muted">{l.payment_status}</td>
                <td className="px-4 py-3 text-muted">{fmtMoney(l.amount, l.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
