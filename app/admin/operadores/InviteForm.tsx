'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { inviteOperator } from '../actions';

const inputCls =
  'rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';

export function InviteForm() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        await inviteOperator(
          String(fd.get('email')),
          String(fd.get('full_name')),
          (fd.get('role') as 'admin' | 'operator') || 'operator',
        );
        setMessage('Invitación enviada. El operador recibirá un email para definir su contraseña y luego podrá enrolar su TOTP.');
        setOpen(false);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al invitar');
      }
    });
  }

  return (
    <div className="glass-card p-4">
      {!open ? (
        <button type="button" className="btn btn-primary !text-xs" onClick={() => setOpen(true)}>
          + Invitar operador
        </button>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Nombre
            <input name="full_name" required className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Email
            <input name="email" type="email" required className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Rol
            <select name="role" className={inputCls} defaultValue="operator">
              <option value="operator">Operador</option>
              <option value="admin">Administrador</option>
            </select>
          </label>
          <button type="submit" disabled={pending} className="btn btn-primary !py-2 !text-xs">
            {pending ? 'Enviando…' : 'Enviar invitación'}
          </button>
          <button type="button" className="btn btn-secondary !py-2 !text-xs" onClick={() => setOpen(false)}>
            Cancelar
          </button>
        </form>
      )}
      {message && <p className="mt-3 text-sm text-emerald-300">{message}</p>}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </div>
  );
}
