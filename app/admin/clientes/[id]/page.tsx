import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { STATUS_LABELS, STATUS_STYLES, fmtDate, fmtMoney, type License } from '../../lib';
import { ClienteForm } from '../ClienteForm';


export default async function ClienteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [{ data: client }, { data: licenses }] = await Promise.all([
    supabase.from('clients').select('*').eq('id', id).single(),
    supabase
      .from('v_licenses')
      .select('*')
      .eq('client_id', id)
      .order('created_at', { ascending: false }),
  ]);

  if (!client) notFound();
  const lics = (licenses ?? []) as License[];

  const totalLicenses = lics.length;
  const activeLicenses = lics.filter((l) => l.effective_status === 'active').length;
  const pendingAmount = lics
    .filter((l) => l.payment_status !== 'paid' && l.payment_status !== 'overdue')
    .reduce((acc, l) => acc + Number(l.amount ?? 0), 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/clientes" className="text-sm text-muted hover:text-bone">
            ← Clientes
          </Link>
          <p className="overline mt-2">{client.rif}</p>
          <h1 className="font-display mt-1 text-3xl font-bold text-bone">{client.name}</h1>
          {client.legal_name && <p className="text-sm text-muted">{client.legal_name}</p>}
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-full border px-3 py-1 text-xs ${client.active ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-zinc-400/30 bg-zinc-500/15 text-zinc-400'}`}>
            {client.active ? 'Activo' : 'Inactivo'}
          </span>
          <ClienteForm mode="edit" client={client} />
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Licencias emitidas', value: totalLicenses },
          { label: 'Licencias activas', value: activeLicenses },
          { label: 'Por cobrar (estimado)', value: fmtMoney(pendingAmount) },
          { label: 'Desde', value: fmtDate(client.created_at) },
        ].map((s) => (
          <div key={s.label} className="glass-card p-4">
            <p className="text-xl font-bold text-bone">{s.value}</p>
            <p className="mt-1 text-xs text-muted">{s.label}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="glass-card p-5">
          <h2 className="overline mb-3">Datos de contacto</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-muted">Email</dt><dd className="text-bone">{client.email ?? '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Teléfono</dt><dd className="text-bone">{client.phone ?? '—'}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Dirección</dt><dd className="text-right text-bone">{client.address ?? '—'}</dd></div>
          </dl>
        </div>
        <div className="glass-card p-5">
          <h2 className="overline mb-3">Notas</h2>
          <p className="whitespace-pre-wrap text-sm text-muted">{client.notes || 'Sin notas.'}</p>
          {client.fiscal_data && Object.keys(client.fiscal_data).length > 0 && (
            <pre className="mt-3 overflow-x-auto rounded-lg bg-space-deep p-3 text-xs text-muted">
              {JSON.stringify(client.fiscal_data, null, 2)}
            </pre>
          )}
        </div>
      </section>

      <section>
        <h2 className="font-display mb-3 text-lg font-semibold text-bone">Historial de licencias</h2>
        {lics.length === 0 ? (
          <div className="glass-card p-6 text-sm text-muted">Este cliente aún no tiene licencias.</div>
        ) : (
          <div className="glass-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-3">Licencia</th>
                  <th className="px-4 py-3">Vigencia</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Pago</th>
                  <th className="px-4 py-3">Emitida</th>
                </tr>
              </thead>
              <tbody>
                {lics.map((l) => (
                  <tr key={l.id} className="border-b border-space-border/50 last:border-0">
                    <td className="px-4 py-3">
                      <Link href={`/admin/licencias/${l.id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                        {l.license_key}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {fmtDate(l.starts_at)} → {fmtDate(l.expires_at)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[l.effective_status]}`}>
                        {STATUS_LABELS[l.effective_status]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {l.payment_condition === 'cash' ? 'Contado' : 'Crédito'} · {l.payment_status}
                    </td>
                    <td className="px-4 py-3 text-muted">{fmtDate(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
