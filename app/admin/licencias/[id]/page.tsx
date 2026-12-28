import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { getLicenseEvents } from '../../actions';
import {
  EVENT_LABELS,
  STATUS_LABELS,
  STATUS_STYLES,
  fmtDate,
  fmtDateTime,
  fmtMoney,
  type License,
} from '../../lib';
import { LicenseActions } from './LicenseActions';
import { ComprobanteLink } from './ComprobanteLink';
import { CertificadoButton } from './CertificadoButton';
import { DevicesSection, type DeviceRow } from './DevicesSection';
import type { Operator } from '../../lib';


export default async function LicenciaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: license } = await supabase.from('v_licenses').select('*').eq('id', id).single();
  if (!license) notFound();
  const l = license as License;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: me } = user
    ? await supabase.from('operators').select('role').eq('id', user.id).single()
    : { data: null };
  const role = ((me as Pick<Operator, 'role'> | null)?.role ?? 'operator') as Operator['role'];

  const [{ data: renewed }, { data: renewsFrom }, { data: devices }, events] = await Promise.all([
    supabase.from('licenses').select('license_key, id').eq('renewed_from_id', id),
    l.renewed_from_id
      ? supabase.from('licenses').select('license_key, id').eq('id', l.renewed_from_id).single()
      : Promise.resolve({ data: null }),
    supabase.from('v_devices').select('*').eq('license_id', id).order('activated_at', { ascending: false }),
    getLicenseEvents(id),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/licencias" className="text-sm text-muted hover:text-bone">
            ← Licencias
          </Link>
          <p className="overline mt-2">{l.product}</p>
          <h1 className="font-display mt-1 font-mono text-2xl font-bold text-bone">{l.license_key}</h1>
          <p className="mt-1 text-sm text-muted">
            <Link href={`/admin/clientes/${l.client_id}`} className="text-indigo-bright hover:underline">
              {l.client_name}
            </Link>{' '}
            · {l.client_rif}
          </p>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs ${STATUS_STYLES[l.effective_status]}`}>
          {STATUS_LABELS[l.effective_status]}
        </span>
      </header>

      {l.status === 'pending' && (
        <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 px-4 py-3 text-sm text-violet-200">
          Esta licencia fue enviada por un analista y está <strong>pendiente de aprobación</strong>.
          Un administrador debe aprobarla (con su código TOTP) para emitirla y generar la constancia.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <LicenseActions license={l} role={role} />
        {l.approved_by && l.status !== 'pending' && (
          <CertificadoButton licenseId={l.id} licenseKey={l.license_key} />
        )}
      </div>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="glass-card p-5">
          <h2 className="overline mb-3">Vigencia</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Inicio</dt><dd className="text-bone">{fmtDateTime(l.starts_at)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Vencimiento</dt><dd className="text-bone">{fmtDateTime(l.expires_at)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Duración</dt><dd className="text-bone">{l.duration_days} días</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Límites</dt><dd className="text-bone">
              {l.max_consultants ?? '∞'} consultores · {l.max_assets ?? '∞'} activos
            </dd></div>
            {renewed && renewed.length > 0 && (
              <div className="flex justify-between"><dt className="text-muted">Renovada en</dt><dd>
                {renewed.map((r) => (
                  <Link key={r.id} href={`/admin/licencias/${r.id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                    {r.license_key}
                  </Link>
                ))}
              </dd></div>
            )}
            {renewsFrom && (
              <div className="flex justify-between"><dt className="text-muted">Renueva a</dt><dd>
                <Link href={`/admin/licencias/${renewsFrom.id}`} className="font-mono text-xs text-indigo-bright hover:underline">
                  {renewsFrom.license_key}
                </Link>
              </dd></div>
            )}
          </dl>
        </div>

        <div className="glass-card p-5">
          <h2 className="overline mb-3">Pago y soporte</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Condición</dt><dd className="text-bone">{l.payment_condition === 'cash' ? 'Contado' : 'Crédito'}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Estado de cobro</dt><dd className="text-bone">{l.payment_status}</dd></div>
            {l.payment_due_at && (
              <div className="flex justify-between"><dt className="text-muted">Vence el cobro</dt><dd className="text-bone">{fmtDate(l.payment_due_at)}</dd></div>
            )}
            <div className="flex justify-between"><dt className="text-muted">Monto</dt><dd className="text-bone">{fmtMoney(l.amount, l.currency)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Referencia</dt><dd className="text-bone">{l.payment_ref ?? '—'}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Comprobante</dt><dd>
              {l.attachment_path ? <ComprobanteLink path={l.attachment_path} /> : '—'}
            </dd></div>
          </dl>
          {l.notes && <p className="mt-3 border-t border-space-border pt-3 text-xs text-muted">{l.notes}</p>}
          {l.status === 'revoked' && l.revoke_reason && (
            <p className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              Revocada: {l.revoke_reason}
            </p>
          )}
          {l.archived_at && (
            <p className="mt-3 rounded-lg border border-zinc-400/30 bg-zinc-500/10 px-3 py-2 text-xs text-zinc-300">
              Archivada{l.archive_reason ? `: ${l.archive_reason}` : ''} — {fmtDateTime(l.archived_at)}
            </p>
          )}
        </div>
      </section>

      <DevicesSection
        licenseId={id}
        devices={(devices ?? []) as DeviceRow[]}
        maxDevices={l.max_devices ?? 1}
        isAdmin={role === 'admin'}
      />

      <section>
        <h2 className="font-display mb-3 text-lg font-semibold text-bone">Auditoría</h2>
        <div className="glass-card p-5">
          <p className="mb-4 text-xs text-muted">
            Emitida por <span className="text-bone">{l.created_by_name ?? '—'}</span>
            {l.approved_by_name && <> · aprobada por <span className="text-bone">{l.approved_by_name}</span></>}
            {' '}el {fmtDateTime(l.created_at)}
          </p>
          {events.length === 0 ? (
            <p className="text-sm text-muted">Sin eventos registrados.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-space-border pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[1.45rem] top-1.5 h-2 w-2 rounded-full bg-indigo-primary" />
                  <div className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-sm font-medium text-bone">
                      {EVENT_LABELS[e.action] ?? e.action}
                    </span>
                    <span className="text-xs text-muted">{e.operator_name ?? 'sistema'}</span>
                    <span className="text-xs text-muted">{fmtDateTime(e.created_at)}</span>
                    {e.totp_verified && (
                      <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                        TOTP verificado
                      </span>
                    )}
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
