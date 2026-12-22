'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClient as createBrowserClient } from '@/app/lib/supabase/client';
import {
  approveLicense,
  extendLicense,
  reactivateLicense,
  registerPayment,
  rejectLicense,
  renewLicense,
  revokeLicense,
  suspendLicense,
} from '../../actions';
import { ensureAal2 } from '../../components/totp';
import { uploadComprobante } from '../../components/upload';
import type { License, OperatorRole } from '../../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

type Action =
  | 'approve'
  | 'reject'
  | 'renew'
  | 'extend'
  | 'suspend'
  | 'reactivate'
  | 'revoke'
  | 'payment'
  | null;

export function LicenseActions({ license, role }: { license: License; role: OperatorRole }) {
  const router = useRouter();
  const [action, setAction] = useState<Action>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const isAdmin = role === 'admin';
  const isPending = license.status === 'pending';
  const canMutate = license.status !== 'revoked' && !isPending;
  const canRegisterPayment = license.payment_status !== 'paid' && license.status !== 'revoked';

  function close() {
    setAction(null);
    setError(null);
  }

  function submit(e: React.FormEvent<HTMLFormElement>, needsTotp: boolean) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const file = fd.get('comprobante') as File | null;

    startTransition(async () => {
      try {
        const supabase = createBrowserClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Sesión expirada');

        if (needsTotp) {
          const code = String(fd.get('totp_code') ?? '').trim();
          const aal = await ensureAal2(supabase, code || undefined);
          if (!aal.ok) throw new Error(aal.error);
        }

        let attachmentPath: string | undefined;
        if (file && file.size > 0) {
          attachmentPath = await uploadComprobante(supabase, file, user.id);
        }

        switch (action) {
          case 'approve':
            await approveLicense(license.id);
            break;
          case 'reject':
            await rejectLicense(license.id, String(fd.get('reason') ?? '').trim());
            break;
          case 'renew':
            await renewLicense(license.id, {
              duration_days: Number(fd.get('duration_days')),
              payment_condition: (fd.get('payment_condition') as 'cash' | 'credit') || undefined,
              credit_days: fd.get('credit_days') ? Number(fd.get('credit_days')) : undefined,
              amount: fd.get('amount') ? Number(fd.get('amount')) : undefined,
              payment_ref: String(fd.get('payment_ref') ?? '').trim() || undefined,
              notes: String(fd.get('notes') ?? '').trim() || undefined,
            });
            break;
          case 'extend':
            await extendLicense(
              license.id,
              Number(fd.get('extra_days')),
              String(fd.get('reason') ?? '').trim() || undefined,
            );
            break;
          case 'suspend':
            await suspendLicense(license.id, String(fd.get('reason') ?? '').trim());
            break;
          case 'reactivate':
            await reactivateLicense(license.id, String(fd.get('reason') ?? '').trim() || undefined);
            break;
          case 'revoke':
            await revokeLicense(license.id, String(fd.get('reason') ?? '').trim());
            break;
          case 'payment':
            await registerPayment(license.id, {
              amount: fd.get('amount') ? Number(fd.get('amount')) : undefined,
              payment_ref: String(fd.get('payment_ref') ?? '').trim() || undefined,
              attachment_path: attachmentPath,
              notes: String(fd.get('notes') ?? '').trim() || undefined,
            });
            break;
        }
        close();
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error en la operación');
      }
    });
  }

  const NEEDS_TOTP: Record<string, boolean> = {
    approve: true,
    reject: true,
    renew: true,
    extend: true,
    revoke: true,
    suspend: false,
    reactivate: true,
    payment: false,
  };

  const TITLES: Record<string, string> = {
    approve: 'Aprobar y emitir licencia',
    reject: 'Rechazar solicitud',
    renew: 'Renovar licencia',
    extend: 'Extender vigencia',
    suspend: 'Suspender licencia',
    reactivate: 'Reactivar licencia',
    revoke: 'Revocar licencia',
    payment: 'Registrar pago',
  };

  return (
    <div className="glass-card flex flex-wrap items-center gap-2 p-4">
      {isPending && isAdmin && (
        <>
          <button type="button" className="btn btn-primary !py-2 !text-xs" onClick={() => setAction('approve')}>
            Aprobar y emitir
          </button>
          <button type="button" className="btn btn-secondary !py-2 !text-xs !text-red-300" onClick={() => setAction('reject')}>
            Rechazar
          </button>
        </>
      )}
      {isPending && !isAdmin && (
        <p className="text-sm text-muted">Enviada a aprobación. Un administrador debe aprobarla.</p>
      )}
      {canMutate && isAdmin && (
        <>
          <button type="button" className="btn btn-primary !py-2 !text-xs" onClick={() => setAction('renew')}>
            Renovar
          </button>
          <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setAction('extend')}>
            Extender
          </button>
          {license.status === 'active' && (
            <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setAction('suspend')}>
              Suspender
            </button>
          )}
          {license.status === 'suspended' && (
            <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setAction('reactivate')}>
              Reactivar
            </button>
          )}
          <button type="button" className="btn btn-secondary !py-2 !text-xs !text-red-300" onClick={() => setAction('revoke')}>
            Revocar
          </button>
        </>
      )}
      {canRegisterPayment && (
        <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setAction('payment')}>
          Registrar pago
        </button>
      )}
      {license.status === 'revoked' && isAdmin && (
        <>
          <button type="button" className="btn btn-primary !py-2 !text-xs" onClick={() => setAction('renew')}>
            Renovar
          </button>
          <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setAction('reactivate')}>
            Reactivar
          </button>
        </>
      )}
      {license.status === 'revoked' && !isAdmin && (
        <p className="text-sm text-muted">Licencia revocada: un administrador puede renovarla o reactivarla.</p>
      )}

      {action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={close}>
          <div className="glass-card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-bold text-bone">{TITLES[action]}</h2>
            {action === 'approve' && (
              <p className="mt-2 text-sm text-muted">
                Al aprobar, la licencia queda <strong className="text-bone">emitida y vigente</strong>{' '}
                y podrás descargar su constancia PDF firmada.
              </p>
            )}
            <form onSubmit={(e) => submit(e, NEEDS_TOTP[action] ?? false)} className="mt-4 space-y-3">
              {action === 'reject' && (
                <label className={labelCls}>
                  Motivo del rechazo *
                  <input name="reason" required className={inputCls} />
                </label>
              )}
              {action === 'renew' && (
                <>
                  <label className={labelCls}>
                    Duración de la renovación (días) *
                    <input name="duration_days" type="number" min={1} required defaultValue={license.duration_days} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Condición de pago
                    <select name="payment_condition" defaultValue={license.payment_condition} className={inputCls}>
                      <option value="cash">Contado</option>
                      <option value="credit">Crédito</option>
                    </select>
                  </label>
                  <label className={labelCls}>
                    Plazo de crédito (días)
                    <input name="credit_days" type="number" min={1} defaultValue={30} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Monto
                    <input name="amount" type="number" min={0} step="0.01" defaultValue={license.amount ?? ''} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Referencia de pago
                    <input name="payment_ref" defaultValue={license.payment_ref ?? ''} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Notas
                    <input name="notes" className={inputCls} />
                  </label>
                </>
              )}
              {action === 'extend' && (
                <>
                  <label className={labelCls}>
                    Días adicionales *
                    <input name="extra_days" type="number" min={1} required className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Motivo
                    <input name="reason" className={inputCls} />
                  </label>
                </>
              )}
              {(action === 'suspend' || action === 'reactivate' || action === 'revoke') && (
                <label className={labelCls}>
                  Motivo {action === 'revoke' ? '*' : ''}
                  <input name="reason" required={action === 'revoke'} className={inputCls} />
                </label>
              )}
              {action === 'payment' && (
                <>
                  <label className={labelCls}>
                    Monto
                    <input name="amount" type="number" min={0} step="0.01" defaultValue={license.amount ?? ''} className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Referencia de pago
                    <input name="payment_ref" className={inputCls} />
                  </label>
                  <label className={labelCls}>
                    Comprobante
                    <input name="comprobante" type="file" accept="image/*,application/pdf" className="text-xs text-muted" />
                  </label>
                  <label className={labelCls}>
                    Notas
                    <input name="notes" className={inputCls} />
                  </label>
                </>
              )}
              {NEEDS_TOTP[action] && (
                <label className={labelCls}>
                  Código TOTP (Authenticator) *
                  <input
                    name="totp_code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    placeholder="000000"
                    className={`${inputCls} font-mono tracking-[0.4em]`}
                  />
                </label>
              )}
              {error && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button type="submit" disabled={pending} className={`btn flex-1 ${action === 'reject' || action === 'revoke' ? '!bg-red-600' : 'btn-primary'}`}>
                  {pending ? 'Procesando…' : 'Confirmar'}
                </button>
                <button type="button" onClick={close} className="btn btn-secondary">
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
