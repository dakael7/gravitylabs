'use client';

import { useState, useTransition } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { createClient } from '@/app/lib/supabase/client';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

type Step = 'idle' | 'enroll' | 'verify';

export function TotpEnroll({ verifiedCount }: { verifiedCount: number }) {
  const [step, setStep] = useState<Step>('idle');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function startEnroll() {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `gravity-admin-${Date.now()}`,
      });
      if (error) {
        setError(error.message);
        return;
      }
      setFactorId(data.id);
      setSecret(data.totp.secret);
      const url = data.totp.qr_code; // SVG data URI
      setQrDataUrl(url);
      setStep('verify');
    });
  }

  function verify() {
    setError(null);
    if (!factorId) return;
    startTransition(async () => {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code,
      });
      if (error) {
        setError('Código inválido. Verifica que usaste el secreto correcto.');
        return;
      }
      setStep('idle');
      setMessage('Segundo factor activado. Las acciones críticas ahora pedirán tu código TOTP.');
      setCode('');
    });
  }

  function unenroll() {
    setError(null);
    startTransition(async () => {
      const supabase = createClient();
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const factor = factors?.totp?.find((f) => f.status === 'verified');
      if (!factor) return;
      const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
      if (error) setError(error.message);
      else setMessage('Segundo factor desactivado.');
    });
  }

  return (
    <div className="glass-card p-5">
      <div className="flex items-center justify-between">
        <h2 className="overline">Verificación en dos pasos (TOTP)</h2>
        {verifiedCount > 0 ? (
          <span className="flex items-center gap-1.5 text-xs text-emerald-300">
            <ShieldCheck size={15} /> Activo ({verifiedCount})
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-xs text-amber-300">
            <ShieldOff size={15} /> No configurado
          </span>
        )}
      </div>

      <p className="mt-3 text-sm text-muted">
        Emisión, renovación, extensión y revocación de licencias exigen un código de 6 dígitos
        de tu app Authenticator (Google Authenticator, Authy, 1Password…). Sin llave estática.
      </p>

      {step === 'verify' && (
        <div className="mt-4 rounded-xl border border-space-border bg-space-deep/60 p-4">
          <p className="text-sm text-bone">Escanea el QR con tu app Authenticator o ingresa el secreto manualmente:</p>
          {qrDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrDataUrl} alt="QR TOTP" className="mx-auto mt-3 h-44 w-44 rounded-lg bg-white p-2" />
          )}
          {secret && (
            <p className="mt-3 break-all text-center font-mono text-xs text-cyan-accent">{secret}</p>
          )}
          <div className="mt-4">
            <label className={labelCls}>
              Código de 6 dígitos
              <input
                className={`${inputCls} font-mono tracking-[0.4em]`}
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
              />
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" className="btn btn-primary flex-1 !text-xs" disabled={pending || code.length !== 6} onClick={verify}>
              {pending ? 'Verificando…' : 'Confirmar y activar'}
            </button>
            <button type="button" className="btn btn-secondary !text-xs" onClick={() => setStep('idle')}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}

      <div className="mt-4 flex gap-2">
        {verifiedCount === 0 && step !== 'verify' && (
          <button type="button" className="btn btn-primary !text-xs" disabled={pending} onClick={startEnroll}>
            Configurar Authenticator
          </button>
        )}
        {verifiedCount > 0 && (
          <button type="button" className="btn btn-secondary !text-xs !text-red-300" disabled={pending} onClick={unenroll}>
            Desactivar 2FA
          </button>
        )}
      </div>
    </div>
  );
}
