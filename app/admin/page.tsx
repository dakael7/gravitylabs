import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { STATUS_LABELS, STATUS_STYLES, fmtDate, daysUntil, type License } from './lib';


export default async function AdminDashboard() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Si el usuario no tiene fila en operators, el layout ya muestra
  // "Cuenta no autorizada"; aquí solo contamos datos.

  const [clientsRes, licensesRes, pendingRes] = await Promise.all([
    supabase.from('clients').select('id', { count: 'exact', head: true }).eq('active', true),
    supabase.from('v_licenses').select('*').order('created_at', { ascending: false }).limit(500),
    supabase
      .from('v_licenses')
      .select('*')
      .in('effective_status', ['pending_payment', 'expiring_soon', 'expired'])
      .order('expires_at', { ascending: true })
      .limit(50),
  ]);

  const licenses = (licensesRes.data ?? []) as License[];
  const alerts = (pendingRes.data ?? []) as License[];

  const countBy = (s: string) => licenses.filter((l) => l.effective_status === s).length;
  const stats = [
    { label: 'Clientes activos', value: clientsRes.count ?? 0, href: '/admin/clientes' },
    { label: 'Licencias activas', value: countBy('active'), href: '/admin/licencias' },
    { label: 'Por vencer', value: countBy('expiring_soon'), href: '/admin/cobranza' },
    { label: 'Vencidas', value: countBy('expired'), href: '/admin/cobranza' },
    { label: 'Pendientes de aprobación', value: countBy('pending'), href: '/admin/licencias?estado=pending' },
    { label: 'Pendientes de pago', value: countBy('pending_payment'), href: '/admin/cobranza' },
    { label: 'Suspendidas', value: countBy('suspended'), href: '/admin/licencias' },
  ];

  return (
    <div className="space-y-8">
      <header>
        <p className="overline">Panel administrativo</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Licencias VELVET</h1>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="glass-card glass-card-hover p-4"
          >
            <p className="text-3xl font-bold text-bone">{s.value}</p>
            <p className="mt-1 text-xs text-muted">{s.label}</p>
          </Link>
        ))}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-bone">Alertas de cobranza</h2>
          <Link href="/admin/cobranza" className="text-sm text-indigo-bright hover:underline">
            Ver todas →
          </Link>
        </div>
        {alerts.length === 0 ? (
          <div className="glass-card p-6 text-sm text-muted">
            No hay licencias por vencer, vencidas ni pendientes de pago.
          </div>
        ) : (
          <div className="glass-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-3">Licencia</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Vence</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody>
                {alerts.slice(0, 10).map((l) => {
                  const d = daysUntil(l.expires_at);
                  return (
                    <tr key={l.id} className="border-b border-space-border/50 last:border-0">
                      <td className="px-4 py-3 font-mono text-xs">{l.license_key}</td>
                      <td className="px-4 py-3">
                        <Link href={`/admin/licencias/${l.id}`} className="text-indigo-bright hover:underline">
                          {l.client_name}
                        </Link>
                        <span className="ml-2 text-xs text-muted">{l.client_rif}</span>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {fmtDate(l.expires_at)}
                        {d !== null && d <= 0 && <span className="ml-1 text-red-300">(vencida)</span>}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLES[l.effective_status]}`}>
                          {STATUS_LABELS[l.effective_status]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
