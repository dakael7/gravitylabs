'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { createApiKey, revokeApiKey } from '../actions';
import { fmtDate, fmtDateTime } from '../lib';

interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export function ApiKeysManager({ keys }: { keys: ApiKeyRow[] }) {
  const router = useRouter();
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get('name') ?? '').trim();
    startTransition(async () => {
      try {
        const { key } = await createApiKey(name);
        setNewKey({ name, key });
        setShowKey(true);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  function onRevoke(id: string) {
    startTransition(async () => {
      try {
        await revokeApiKey(id);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  return (
    <div className="space-y-4">
      {newKey && (
        <div className="glass-card border-cyan-accent/40 p-5">
          <h2 className="font-display text-base font-bold text-bone">
            Clave creada para “{newKey.name}”
          </h2>
          <p className="mt-1 text-xs text-amber-300">
            Cópiala ahora: no se volverá a mostrar.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded-lg bg-space-deep px-3 py-2 font-mono text-xs text-cyan-accent">
              {showKey ? newKey.key : 'vlv_**************************************'}
            </code>
            <button type="button" className="btn btn-secondary !p-2" onClick={() => setShowKey(!showKey)}>
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
            <button
              type="button"
              className="btn btn-secondary !p-2"
              onClick={() => {
                navigator.clipboard.writeText(newKey.key);
                setCopied(true);
              }}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </div>
          <button type="button" className="btn btn-secondary mt-3 !text-xs" onClick={() => setNewKey(null)}>
            Ya la guardé
          </button>
        </div>
      )}

      <form onSubmit={onCreate} className="glass-card flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Nombre de la clave (ej. “VELVET Prices producción”)
          <input name="name" required className="rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary" />
        </label>
        <button type="submit" disabled={pending} className="btn btn-primary !py-2 !text-xs">
          {pending ? 'Generando…' : 'Generar clave'}
        </button>
        {error && <p className="w-full text-sm text-red-300">{error}</p>}
      </form>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3">Nombre</th>
              <th className="px-4 py-3">Prefijo</th>
              <th className="px-4 py-3">Scopes</th>
              <th className="px-4 py-3">Último uso</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Creada</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {keys.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No hay claves de API.
                </td>
              </tr>
            )}
            {keys.map((k) => (
              <tr key={k.id} className="border-b border-space-border/50 last:border-0">
                <td className="px-4 py-3 font-medium text-bone">{k.name}</td>
                <td className="px-4 py-3 font-mono text-xs text-muted">{k.key_prefix}…</td>
                <td className="px-4 py-3 text-xs text-muted">{k.scopes.join(', ')}</td>
                <td className="px-4 py-3 text-muted">{k.last_used_at ? fmtDateTime(k.last_used_at) : 'Nunca'}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${k.active ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-zinc-400/30 bg-zinc-500/15 text-zinc-400'}`}>
                    {k.active ? 'Activa' : 'Revocada'}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">{fmtDate(k.created_at)}</td>
                <td className="px-4 py-3">
                  {k.active && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => onRevoke(k.id)}
                      className="rounded-lg border border-red-400/30 px-2 py-1 text-xs text-red-300 hover:bg-red-500/10"
                    >
                      Revocar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="glass-card p-5">
        <h2 className="overline mb-2">Cómo consume VELVET Prices</h2>
        <pre className="overflow-x-auto rounded-lg bg-space-deep p-4 font-mono text-xs text-muted">
{`POST {SUPABASE_URL}/functions/v1/validate-license
Headers: x-api-key: vlv_...
Body: { "license_key": "VLVT-XXXX-XXXX-XXXX" }
   ó  { "rif": "J-12345678-9" }   # devuelve todas las licencias del cliente

Respuesta: { valid, license: { status, expires_at, days_remaining,
  limits: { max_consultants, max_assets }, payment_status, client } }`}
        </pre>
      </div>
    </div>
  );
}
