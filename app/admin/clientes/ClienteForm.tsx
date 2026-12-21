'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createClientRecord, updateClient } from '../actions';
import type { Client } from '../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

export function ClienteForm({ mode, client }: { mode: 'create' | 'edit'; client?: Client }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const input = {
      rif: String(fd.get('rif') ?? '').trim(),
      name: String(fd.get('name') ?? '').trim(),
      legal_name: String(fd.get('legal_name') ?? '').trim() || undefined,
      phone: String(fd.get('phone') ?? '').trim() || undefined,
      email: String(fd.get('email') ?? '').trim() || undefined,
      address: String(fd.get('address') ?? '').trim() || undefined,
      notes: String(fd.get('notes') ?? '').trim() || undefined,
    };
    startTransition(async () => {
      try {
        if (mode === 'create') await createClientRecord(input);
        else if (client) await updateClient(client.id, input);
        setOpen(false);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error al guardar');
      }
    });
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-primary">
        {mode === 'create' ? '+ Nuevo cliente' : 'Editar'}
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(false)}>
      <div
        className="glass-card max-h-[90dvh] w-full max-w-lg overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg font-bold text-bone">
          {mode === 'create' ? 'Nuevo cliente' : 'Editar cliente'}
        </h2>
        <form onSubmit={onSubmit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            RIF *
            <input name="rif" required defaultValue={client?.rif} placeholder="J-12345678-9" className={inputCls} />
          </label>
          <label className={labelCls}>
            Nombre comercial *
            <input name="name" required defaultValue={client?.name} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Razón social
            <input name="legal_name" defaultValue={client?.legal_name ?? ''} className={inputCls} />
          </label>
          <label className={labelCls}>
            Email
            <input name="email" type="email" defaultValue={client?.email ?? ''} className={inputCls} />
          </label>
          <label className={labelCls}>
            Teléfono
            <input name="phone" defaultValue={client?.phone ?? ''} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Dirección fiscal
            <input name="address" defaultValue={client?.address ?? ''} className={inputCls} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>
            Notas
            <textarea name="notes" rows={2} defaultValue={client?.notes ?? ''} className={inputCls} />
          </label>
          {error && <p className="text-sm text-red-300 sm:col-span-2">{error}</p>}
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={pending} className="btn btn-primary flex-1">
              {pending ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn btn-secondary">
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
