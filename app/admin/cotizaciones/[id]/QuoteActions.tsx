'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient as createBrowserClient } from '@/app/lib/supabase/client';
import { deleteQuote, loseQuote, sendQuote, winQuote } from '../../actions';
import { ensureAal2 } from '../../components/totp';
import type { OperatorRole, Quote } from '../../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

type Action = 'send' | 'win' | 'lose' | 'delete' | null;

const NEEDS_TOTP: Record<string, boolean> = {
  send: false,
  win: true,
  lose: true,
  delete: false,
};

const TITLES: Record<string, string> = {
  send: 'Enviar cotización al cliente',
  win: 'Marcar como ganada',
  lose: 'Marcar como perdida',
  delete: 'Eliminar borrador',
};

export function QuoteActions({ quote, role }: { quote: Quote; role: OperatorRole }) {
  const router = useRouter();
  const [action, setAction] = useState<Action>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const isAdmin = role === 'admin';
  const isClosed = quote.status === 'won' || quote.status === 'lost';
  const isDraft = quote.status === 'draft';

  function close() {
    setAction(null);
    setError(null);
  }

  function submit(e: React.FormEvent<HTMLFormElement>, needsTotp: boolean) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);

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

        switch (action) {
          case 'send':
            await sendQuote(quote.id);
            break;
          case 'win':
            await winQuote(quote.id, String(fd.get('reason') ?? '').trim() || undefined);
            break;
          case 'lose':
            await loseQuote(quote.id, String(fd.get('reason') ?? '').trim());
            break;
          case 'delete':
            await deleteQuote(quote.id);
            router.push('/admin/cotizaciones');
            router.refresh();
            return;
        }
        close();
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error en la operación');
      }
    });
  }

  return (
    <div className="glass-card flex flex-wrap items-center gap-2 p-4">
      {!isClosed && (
        <>
          <Link href={`/admin/cotizaciones/${quote.id}/editar`} className="btn btn-secondary !py-2 !text-xs">
            Editar
          </Link>
          {isDraft && (
            <>
              <button type="button" className="btn btn-primary !py-2 !text-xs" onClick={() => setAction('send')}>
                Enviar al cliente
              </button>
              <button type="button" className="btn btn-secondary !py-2 !text-xs !text-red-300" onClick={() => setAction('delete')}>
                Eliminar borrador
              </button>
            </>
          )}
        </>
      )}
      {isAdmin && !isClosed && (
        <>
          <button type="button" className="btn btn-secondary !py-2 !text-xs !text-emerald-300" onClick={() => setAction('win')}>
            Ganar
          </button>
          <button type="button" className="btn btn-secondary !py-2 !text-xs !text-red-300" onClick={() => setAction('lose')}>
            Perder
          </button>
        </>
      )}
      <a href={`/admin/cotizaciones/${quote.id}/pdf`} className="btn btn-secondary !py-2 !text-xs" download>
        Descargar PDF
      </a>

      {action && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={close}>
          <div className="glass-card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-bold text-bone">{TITLES[action]}</h2>
            {action === 'send' && (
              <p className="mt-2 text-sm text-muted">
                La cotización pasará a estado <strong className="text-bone">enviada</strong> y empezará a
                contar su tiempo de validez. Podrás descargar el PDF para enviárselo al cliente.
              </p>
            )}
            {action === 'win' && (
              <p className="mt-2 text-sm text-muted">
                Marcarla como <strong className="text-emerald-300">ganada</strong> la cierra
                comercialmente. Quedará lista para el futuro módulo de facturación.
              </p>
            )}
            {action === 'lose' && (
              <p className="mt-2 text-sm text-muted">
                Marcarla como <strong className="text-red-300">perdida</strong> la saca del pipeline.
                El motivo queda en auditoría.
              </p>
            )}
            {action === 'delete' && (
              <p className="mt-2 text-sm text-muted">
                Se eliminará el borrador <strong className="text-bone">{quote.quote_number}</strong> y
                todas sus líneas. Esta acción no se puede deshacer.
              </p>
            )}
            <form onSubmit={(e) => submit(e, NEEDS_TOTP[action] ?? false)} className="mt-4 space-y-3">
              {(action === 'win' || action === 'lose' || action === 'delete') && (
                <label className={labelCls}>
                  Motivo {action === 'lose' ? '*' : ''}
                  <input name="reason" required={action === 'lose'} className={inputCls} />
                </label>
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
                <button type="submit" disabled={pending} className={`btn flex-1 ${action === 'lose' || action === 'delete' ? '!bg-red-600' : 'btn-primary'}`}>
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
