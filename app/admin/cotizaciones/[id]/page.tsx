import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { getQuote, getQuoteEvents } from '../../actions';
import {
  QUOTE_EVENT_LABELS,
  QUOTE_STATUS_LABELS,
  QUOTE_STATUS_STYLES,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  type OperatorRole,
} from '../../lib';
import { QuoteActions } from './QuoteActions';

export default async function CotizacionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const data = await getQuote(id);
  if (!data) notFound();
  const { quote: q, items } = data;

  const [{ data: me }, events] = await Promise.all([
    supabase.from('operators').select('role').eq('id', user.id).single(),
    getQuoteEvents(id),
  ]);
  const role = ((me as { role?: OperatorRole } | null)?.role ?? 'analyst') as OperatorRole;

  const eff = q.effective_status ?? 'draft';
  const clientName = q.client_name ?? q.prospect_name ?? '—';
  const clientRif = q.client_rif ?? q.prospect_rif ?? '—';

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/cotizaciones" className="text-sm text-muted hover:text-bone">
            ← Cotizaciones
          </Link>
          <p className="overline mt-2">Cotización</p>
          <h1 className="font-display mt-1 font-mono text-2xl font-bold text-bone">{q.quote_number}</h1>
          <p className="mt-1 text-sm text-muted">
            {clientName} · {clientRif}
          </p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs ${QUOTE_STATUS_STYLES[eff]}`}>
          {QUOTE_STATUS_LABELS[eff]}
        </span>
      </header>

      <QuoteActions quote={q} role={role} />

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="glass-card p-5">
          <h2 className="overline mb-3">Condiciones</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Emitida</dt><dd className="text-bone">{fmtDateTime(q.issued_at)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Válida hasta</dt><dd className="text-bone">{fmtDate(q.valid_until)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Validez</dt><dd className="text-bone">{q.validity_days} días</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Moneda</dt><dd className="text-bone">{q.currency}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">IVA</dt><dd className="text-bone">{q.tax_rate}%</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Creada por</dt><dd className="text-bone">{q.created_by_name ?? '—'}</dd></div>
            {q.sent_at && (
              <div className="flex justify-between"><dt className="text-muted">Enviada</dt><dd className="text-bone">{fmtDateTime(q.sent_at)}{q.sent_by_name ? ` · ${q.sent_by_name}` : ''}</dd></div>
            )}
          </dl>
        </div>

        <div className="glass-card p-5">
          <h2 className="overline mb-3">Cliente</h2>
          {q.client_id ? (
            <>
              <p className="text-bone">
                <Link href={`/admin/clientes/${q.client_id}`} className="text-indigo-bright hover:underline">
                  {q.client_name}
                </Link>
              </p>
              <p className="text-sm text-muted">{q.client_rif}{q.client_legal_name ? ` · ${q.client_legal_name}` : ''}</p>
            </>
          ) : (
            <>
              <p className="text-bone">{q.prospect_name}</p>
              <p className="text-sm text-muted">
                {[q.prospect_rif, q.prospect_email, q.prospect_phone].filter(Boolean).join(' · ') || 'Prospecto sin datos de contacto'}
              </p>
              <p className="mt-2 text-xs text-muted">Prospecto — aún no es cliente registrado.</p>
            </>
          )}
          {(q.status === 'won' || q.status === 'lost') && (
            <div className="mt-4 border-t border-space-border pt-3 text-sm">
              <p className="text-muted">
                {q.status === 'won' ? 'Ganada' : 'Perdida'} por{' '}
                <span className="text-bone">{q.closed_by_name ?? '—'}</span> el {fmtDateTime(q.closed_at)}
              </p>
              {q.close_reason && <p className="mt-1 text-xs text-muted">Motivo: {q.close_reason}</p>}
            </div>
          )}
        </div>
      </section>

      {/* Ítems + totales */}
      <section className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Artículo / servicio</th>
                <th className="px-4 py-3 text-right">Cant.</th>
                <th className="px-4 py-3 text-right">P. unitario</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-b border-space-border/50 last:border-0">
                  <td className="px-4 py-3">
                    <span className="text-bone">{i.description}</span>
                    {i.product_name && <span className="ml-2 text-xs text-muted">· {i.product_name}</span>}
                  </td>
                  <td className="px-4 py-3 text-right text-muted">{Number(i.quantity).toLocaleString('es-VE')}</td>
                  <td className="px-4 py-3 text-right text-muted">{fmtMoney(Number(i.unit_price), q.currency)}</td>
                  <td className="px-4 py-3 text-right text-bone">{fmtMoney(Number(i.quantity) * Number(i.unit_price), q.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="glass-card h-fit space-y-1 p-4 text-sm">
          <div className="flex justify-between text-muted">
            <span>Subtotal</span>
            <span className="font-mono">{fmtMoney(Number(q.subtotal), q.currency)}</span>
          </div>
          <div className="flex justify-between text-muted">
            <span>IVA ({q.tax_rate}%)</span>
            <span className="font-mono">{fmtMoney(Number(q.tax_amount), q.currency)}</span>
          </div>
          <div className="flex justify-between border-t border-space-border pt-2 font-bold text-bone">
            <span>Total</span>
            <span className="font-mono text-cyan-accent">{fmtMoney(Number(q.total), q.currency)}</span>
          </div>
        </div>
      </section>

      {(q.notes || q.internal_notes) && (
        <section className="grid gap-4 sm:grid-cols-2">
          {q.notes && (
            <div className="glass-card p-5">
              <h2 className="overline mb-2">Notas para el cliente</h2>
              <p className="whitespace-pre-wrap text-sm text-muted">{q.notes}</p>
            </div>
          )}
          {q.internal_notes && (
            <div className="glass-card p-5">
              <h2 className="overline mb-2">Notas internas</h2>
              <p className="whitespace-pre-wrap text-sm text-muted">{q.internal_notes}</p>
            </div>
          )}
        </section>
      )}

      <section>
        <h2 className="font-display mb-3 text-lg font-semibold text-bone">Historial</h2>
        <div className="glass-card p-5">
          {events.length === 0 ? (
            <p className="text-sm text-muted">Sin eventos registrados.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-space-border pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[1.45rem] top-1.5 h-2 w-2 rounded-full bg-indigo-primary" />
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-sm font-medium text-bone">
                      {QUOTE_EVENT_LABELS[e.action] ?? e.action}
                    </span>
                    <span className="text-xs text-muted">{e.operator_name ?? 'sistema'}</span>
                    <span className="text-xs text-muted">{fmtDateTime(e.created_at)}</span>
                  </div>
                  {Object.keys(e.payload).length > 0 && (
                    <pre className="mt-1 overflow-x-auto rounded-lg bg-space-deep p-2 text-[11px] text-muted">
                      {JSON.stringify(e.payload, null, 2)}
                    </pre>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
