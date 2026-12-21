'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Package, Pencil, Plus } from 'lucide-react';
import { createProduct, updateProduct } from '../actions';
import type { Product } from '../lib';

const inputCls =
  'w-full rounded-xl border border-space-border bg-space-deep px-3 py-2 text-sm text-bone outline-none focus:border-indigo-primary';
const labelCls = 'flex flex-col gap-1 text-xs text-muted';

export function ProductosManager({ products, isAdmin }: { products: Product[]; isAdmin: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    const input = {
      code: String(fd.get('code') ?? ''),
      name: String(fd.get('name') ?? ''),
      description: String(fd.get('description') ?? '').trim() || undefined,
      version: String(fd.get('version') ?? '').trim() || undefined,
      active: fd.get('active') === 'on',
    };
    startTransition(async () => {
      try {
        if (editing === 'new') await createProduct(input);
        else if (editing) await updateProduct(editing.id, input);
        setEditing(null);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  function toggleActive(p: Product) {
    startTransition(async () => {
      try {
        await updateProduct(p.id, { active: !p.active });
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Error');
      }
    });
  }

  return (
    <div className="space-y-4">
      {isAdmin && (
        <button type="button" className="btn btn-primary !py-2 !text-xs" onClick={() => { setError(null); setEditing('new'); }}>
          <Plus size={14} /> Nuevo producto
        </button>
      )}
      {error && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}

      <div className="glass-card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wider text-muted">
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Código</th>
              <th className="px-4 py-3">Versión</th>
              <th className="px-4 py-3">Estado</th>
              {isAdmin && <th className="px-4 py-3 text-right">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {products.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-muted">Sin productos registrados.</td></tr>
            )}
            {products.map((p) => (
              <tr key={p.id} className="border-b border-space-border/50 last:border-0">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Package size={15} className="text-indigo-bright" />
                    <div>
                      <p className="font-medium text-bone">{p.name}</p>
                      {p.description && <p className="text-xs text-muted">{p.description}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted">{p.code}</td>
                <td className="px-4 py-3 text-muted">{p.version ?? '—'}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${p.active ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-zinc-400/30 bg-zinc-500/15 text-zinc-400'}`}>
                    {p.active ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button type="button" className="btn btn-secondary !px-2.5 !py-1 !text-xs" onClick={() => { setError(null); setEditing(p); }}>
                        <Pencil size={12} /> Editar
                      </button>
                      <button type="button" className="btn btn-secondary !px-2.5 !py-1 !text-xs" disabled={pending} onClick={() => toggleActive(p)}>
                        {p.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setEditing(null)}>
          <div className="glass-card w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-bold text-bone">
              {editing === 'new' ? 'Nuevo producto' : `Editar ${editing.name}`}
            </h2>
            <form onSubmit={submit} className="mt-4 space-y-3">
              <label className={labelCls}>
                Nombre *
                <input name="name" required defaultValue={editing === 'new' ? '' : editing.name} className={inputCls} />
              </label>
              <label className={labelCls}>
                Código * <span className="normal-case text-muted">(slug, ej. velvet-prices)</span>
                <input
                  name="code"
                  required
                  defaultValue={editing === 'new' ? '' : editing.code}
                  disabled={editing !== 'new'}
                  pattern="[a-z0-9-]+"
                  className={`${inputCls} font-mono ${editing !== 'new' ? 'opacity-60' : ''}`}
                />
              </label>
              <label className={labelCls}>
                Versión
                <input name="version" defaultValue={editing === 'new' ? '' : editing.version ?? ''} placeholder="1.0" className={inputCls} />
              </label>
              <label className={labelCls}>
                Descripción
                <input name="description" defaultValue={editing === 'new' ? '' : editing.description ?? ''} className={inputCls} />
              </label>
              <label className="flex items-center gap-2 text-sm text-bone">
                <input type="checkbox" name="active" defaultChecked={editing === 'new' ? true : editing.active} className="accent-indigo-500" />
                Producto activo (aparece al emitir licencias)
              </label>
              {error && <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button type="submit" disabled={pending} className="btn btn-primary flex-1">
                  {pending ? 'Guardando…' : 'Guardar'}
                </button>
                <button type="button" onClick={() => setEditing(null)} className="btn btn-secondary">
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
