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

  // eslint-disable-next-line react-hooks/purity -- server component: la fecha se evalúa por request
  const since24 = new Date(Date.now() - 864e5).toISOString();
  const [clientsRes, licensesRes, pendingRes, dlTotalRes, dl24Res, activeLicClientsRes] =
    await Promise.all([
      // Total de clientes registrados (solo alimenta el subtexto).
      supabase.from('clients').select('id', { count: 'exact', head: true }),
      supabase.from('v_licenses').select('*').order('created_at', { ascending: false }).limit(500),
      supabase
        .from('v_licenses')
        .select('*')
        .in('effective_status', ['pending_payment', 'expiring_soon', 'expired'])
        .order('expires_at', { ascending: true })
        .limit(50),
      supabase.from('download_events').select('id', { count: 'exact', head: true }),
      supabase
        .from('download_events')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', since24),
      // Regla de negocio "Clientes activos": NO es el flag active del
      // cliente ni el status de licencia aislado — es el conjunto de
      // client_id distintos que poseen al menos una licencia vigente
      // (effective_status='active': ni vencida, suspendida, revocada,
      // pendiente ni archivada). Si "Licencias activas" es 0, este
      // conteo es 0 por construcción.
      supabase
        .from('v_licenses')
        .select('client_id')
        .eq('effective_status', 'active')
        .limit(10000),
    ]);

  const licenses = (licensesRes.data ?? []) as License[];
  const alerts = (pendingRes.data ?? []) as License[];
  const activeClientIds = new Set(
    (activeLicClientsRes.data ?? [])
      .map((l) => (l as { client_id: string | null }).client_id)
      .filter((id): id is string => Boolean(id)),
  );

  const countBy = (s: string) => licenses.filter((l) => l.effective_status === s).length;
  const stats = [
    {
      label: 'Clientes activos',
      value: activeClientIds.size,
      href: '/admin/clientes',
      // Subtexto sutil: visibilidad de la cartera registrada total
      // sin licencias vigentes, sin inflar la métrica principal.
      sub: `${clientsRes.count ?? 0} registrados en total`,
    },
    { label: 'Licencias activas', value: countBy('active'), href: '/admin/licencias' },
    { label: 'Por vencer', value: countBy('expiring_soon'), href: '/admin/cobranza' },
    { label: 'Vencidas', value: countBy('expired'), href: '/admin/cobranza' },
    { label: 'Pendientes de aprobación', value: countBy('pending'), href: '/admin/licencias?estado=pending' },
    { label: 'Pendientes de pago', value: countBy('pending_payment'), href: '/admin/cobranza' },
    { label: 'Suspendidas', value: countBy('suspended'), href: '/admin/licencias' },
    { label: 'Descargas (24h)', value: dl24Res.count ?? 0, href: '/admin/reportes/descargas-publicas' },
    { label: 'Descargas totales', value: dlTotalRes.count ?? 0, href: '/admin/reportes/descargas-publicas' },
  ];

  return (
    <div className="space-y-8">
      <header>
        <p className="overline">Panel administrativo</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Resumen</h1>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="glass-card glass-card-hover p-4"
          >
            <p className="truncate text-2xl font-bold text-bone sm:text-3xl">{s.value}</p>
            <p className="mt-1 text-xs text-muted">{s.label}</p>
            {'sub' in s && s.sub && (
              <p className="mt-0.5 text-[10px] text-muted/60">{s.sub}</p>
            )}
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
          <>
            {/* Vista móvil en tarjetas (sin scroll horizontal) */}
            <div className="space-y-2.5 md:hidden">
              {alerts.slice(0, 10).map((l) => {
                const d = daysUntil(l.expires_at);
                return (
                  <Link
                    key={l.id}
                    href={`/admin/licencias/${l.id}`}
                    className="glass-card block p-4 transition-colors active:bg-white/[0.04]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-bone">{l.client_name}</p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{l.license_key}</p>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${STATUS_STYLES[l.effective_status]}`}>
                        {STATUS_LABELS[l.effective_status]}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-xs text-muted">
                      <span>{l.client_rif}</span>
                      <span>
                        {fmtDate(l.expires_at)}
                        {d !== null && d <= 0 && <span className="ml-1 text-red-300">(vencida)</span>}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Vista desktop en tabla */}
            <div className="glass-card hidden overflow-x-auto md:block">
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
          </>
        )}
      </section>
    </div>
  );
}
