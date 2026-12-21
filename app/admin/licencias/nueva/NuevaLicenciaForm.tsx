'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy } from 'lucide-react';
import { createClient as createBrowserClient } from '@/app/lib/supabase/client';
import { issueLicense, type IssueLicenseInput } from '../../actions';
import { ensureAal2 } from '../../components/totp';
import { uploadComprobante } from '../../components/upload';
import type { Client, OperatorRole, Product } from '../../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

type ClientLite = Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>;

export function NuevaLicenciaForm({
  clients,
  products,
  role,
}: {
  clients: ClientLite[];
  products: Product[];
  role: OperatorRole;
}) {
  const router = useRouter();
  const [clientMode, setClientMode] = useState<'existing' | 'new'>('existing');
  const [paymentCondition, setPaymentCondition] = useState<'cash' | 'credit'>('cash');
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ key: string; id: string; pending: boolean } | null>(null);
  const isAdmin = role === 'admin';
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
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

        if (isAdmin) {
          const code = String(fd.get('totp_code') ?? '').trim();
          const aal = await ensureAal2(supabase, code || undefined);
          if (!aal.ok) throw new Error(aal.error);
        }

        let attachmentPath: string | undefined;
        if (file && file.size > 0) {
          attachmentPath = await uploadComprobante(supabase, file, user.id);
        }

        const newClient =
          clientMode === 'new'
            ? {
                rif: String(fd.get('rif') ?? '').trim(),
                name: String(fd.get('name') ?? '').trim(),
                legal_name: String(fd.get('legal_name') ?? '').trim() || undefined,
                phone: String(fd.get('phone') ?? '').trim() || undefined,
                email: String(fd.get('email') ?? '').trim() || undefined,
                address: String(fd.get('address') ?? '').trim() || undefined,
              }
            : undefined;

        const input: IssueLicenseInput = {
          client_id: clientMode === 'existing' ? String(fd.get('client_id')) : undefined,
          new_client: newClient,
          product_id: String(fd.get('product_id') ?? '') || undefined,
          max_devices: Number(fd.get('max_devices')) || 1,
          duration_days: Number(fd.get('duration_days')),
          payment_condition: paymentCondition,
          credit_days: paymentCondition === 'credit' ? Number(fd.get('credit_days')) : undefined,
          amount: fd.get('amount') ? Number(fd.get('amount')) : undefined,
          currency: String(fd.get('currency') ?? 'USD'),
          payment_ref: String(fd.get('payment_ref') ?? '').trim() || undefined,
          attachment_path: attachmentPath,
          max_consultants: fd.get('max_consultants') ? Number(fd.get('max_consultants')) : null,
          max_assets: fd.get('max_assets') ? Number(fd.get('max_assets')) : null,
          notes: String(fd.get('notes') ?? '').trim() || undefined,
        };

        const license = await issueLicense(input);
        setIssued({ key: license.license_key, id: license.id, pending: (license as { pendingApproval?: boolean }).pendingApproval === true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al emitir la licencia');
      }
    });
  }

  if (issued) {
    return (
      <div className="glass-card max-w-xl p-8 text-center">
        <Check className="mx-auto text-emerald-400" size={40} />
        <h2 className="font-display mt-3 text-xl font-bold text-bone">
          {issued.pending ? 'Solicitud enviada a aprobación' : 'Licencia emitida y firmada'}
        </h2>
        <p className="mt-1 font-mono text-lg text-cyan-accent">{issued.key}</p>
        <p className="mt-2 text-sm text-muted">
          {issued.pending
            ? 'Un administrador debe aprobarla con su código TOTP para emitirla y generar la constancia.'
            : 'El operador y el timestamp quedaron registrados en la auditoría.'}
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              navigator.clipboard.writeText(issued.key);
              setCopied(true);
            }}
          >
            {copied ? 'Copiado' : <><Copy size={15} /> Copiar clave</>}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => router.push(`/admin/licencias/${issued.id}`)}>
            Ver licencia
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => { setIssued(null); router.refresh(); }}>
            Emitir otra
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="glass-card max-w-2xl space-y-6 p-6">
      {/* Cliente */}
      <fieldset>
        <legend className="overline mb-3">Cliente</legend>
        <div className="mb-3 flex gap-2">
          {(['existing', 'new'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setClientMode(m)}
              className={`rounded-full border px-4 py-1.5 text-xs ${clientMode === m ? 'border-indigo-primary bg-indigo-primary/20 text-bone' : 'border-space-border text-muted'}`}
            >
              {m === 'existing' ? 'Cliente registrado' : 'Crear cliente nuevo'}
            </button>
          ))}
        </div>

        {clientMode === 'existing' ? (
          <label className={labelCls}>
            Seleccionar cliente *
            <select name="client_id" required className={inputCls}>
              <option value="">— Elegir —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.rif}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={labelCls}>
              RIF *
              <input name="rif" required placeholder="J-12345678-9" className={inputCls} />
            </label>
            <label className={labelCls}>
              Nombre comercial *
              <input name="name" required className={inputCls} />
            </label>
            <label className={`${labelCls} sm:col-span-2`}>
              Razón social
              <input name="legal_name" className={inputCls} />
            </label>
            <label className={labelCls}>
              Email
              <input name="email" type="email" className={inputCls} />
            </label>
            <label className={labelCls}>
              Teléfono
              <input name="phone" className={inputCls} />
            </label>
            <label className={`${labelCls} sm:col-span-2`}>
              Dirección fiscal
              <input name="address" className={inputCls} />
            </label>
          </div>
        )}
      </fieldset>

      {/* Producto */}
      <fieldset>
        <legend className="overline mb-3">Software</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            Producto *
            <select name="product_id" required className={inputCls} defaultValue={products[0]?.id ?? ''}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.version ? ` · v${p.version}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className={labelCls}>
            Dispositivos simultáneos *
            <input name="max_devices" type="number" min={1} defaultValue={1} required className={inputCls} />
          </label>
        </div>
        <p className="mt-2 text-xs text-muted">
          La licencia solo podrá activarse en el software elegido y en hasta N
          dispositivos a la vez. Un equipo solo puede tener una licencia activa.
        </p>
      </fieldset>

      {/* Vigencia */}
      <fieldset>
        <legend className="overline mb-3">Vigencia</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className={labelCls}>
            Duración (días) *
            <input name="duration_days" type="number" min={1} required defaultValue={365} className={inputCls} />
          </label>
          <label className={labelCls}>
            Consultores máx.
            <input name="max_consultants" type="number" min={0} placeholder="Sin límite" className={inputCls} />
          </label>
          <label className={labelCls}>
            Activos máx.
            <input name="max_assets" type="number" min={0} placeholder="Sin límite" className={inputCls} />
          </label>
          <label className={labelCls}>
            Notas
            <input name="notes" className={inputCls} />
          </label>
        </div>
      </fieldset>

      {/* Pago */}
      <fieldset>
        <legend className="overline mb-3">Condición de pago</legend>
        <div className="flex gap-2">
          {(['cash', 'credit'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setPaymentCondition(c)}
              className={`rounded-full border px-4 py-1.5 text-xs ${paymentCondition === c ? 'border-indigo-primary bg-indigo-primary/20 text-bone' : 'border-space-border text-muted'}`}
            >
              {c === 'cash' ? 'Contado (pagada al emitir)' : 'Crédito (generar alerta de cobro)'}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {paymentCondition === 'credit' && (
            <label className={labelCls}>
              Plazo de crédito (días) *
              <input name="credit_days" type="number" min={1} defaultValue={30} required className={inputCls} />
            </label>
          )}
          <label className={labelCls}>
            Monto
            <input name="amount" type="number" min={0} step="0.01" placeholder="0.00" className={inputCls} />
          </label>
          <label className={labelCls}>
            Moneda
            <input name="currency" defaultValue="USD" maxLength={3} className={inputCls} />
          </label>
          <label className={labelCls}>
            Referencia de pago
            <input name="payment_ref" placeholder="Nº transferencia, etc." className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Comprobante / evidencia (opcional)
            <input name="comprobante" type="file" accept="image/*,application/pdf" className="text-xs text-muted" />
          </label>
        </div>
      </fieldset>

      {/* Firma TOTP (solo admin; analista envía a aprobación) */}
      {isAdmin && (
      <fieldset className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4">
        <legend className="overline px-1" style={{ color: '#fbbf24' }}>Aprobación con 2FA</legend>
        <p className="mb-3 text-xs text-muted">
          Confirma la emisión con el código de 6 dígitos de tu app Authenticator.
          Si tu sesión ya está verificada, puedes dejarlo vacío.
        </p>
        <label className={labelCls}>
          Código TOTP
          <input
            name="totp_code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="000000"
            className={`${inputCls} max-w-[10rem] font-mono tracking-[0.4em]`}
          />
        </label>
      </fieldset>
      )}

      {error && <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? 'Procesando…' : isAdmin ? 'Emitir y firmar licencia' : 'Enviar a aprobación'}
      </button>
    </form>
  );
}
