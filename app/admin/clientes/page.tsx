import Link from 'next/link';
import { createClient } from '@/app/lib/supabase/server';
import { fmtDate, type Client } from '../lib';
import { ClienteForm } from './ClienteForm';


export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = '' } = await searchParams;
  const supabase = await createClient();

  let query = supabase
    .from('clients')
    .select('*, licenses(id)')
    .order('name', { ascending: true })
    .limit(200);

  if (q.trim()) {
    query = query.or(`rif.ilike.%${q}%,name.ilike.%${q}%,legal_name.ilike.%${q}%`);
  }

  const { data: clients } = await query;
  const rows = (clients ?? []) as (Client & { licenses: { id: string }[] })[];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="overline">Clientes</p>
          <h1 className="font-display mt-1 text-3xl font-bold text-bone">Cartera de clientes</h1>
        </div>
        <ClienteForm mode="create" />
      </header>

      <form className="flex gap-2" action="/admin/clientes" method="get">
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por RIF, nombre o razón social…"
          className="w-full max-w-md rounded-xl border border-space-border bg-space-deep px-4 py-2.5 text-sm text-bone outline-none focus:border-indigo-primary"
        />
        <button type="submit" className="btn btn-secondary">Buscar</button>
      </form>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3">RIF</th>
              <th className="px-4 py-3">Nombre</th>
              <th className="px-4 py-3">Contacto</th>
              <th className="px-4 py-3">Licencias</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Alta</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  Sin clientes{q ? ' para esa búsqueda' : ''}. Crea el primero.
                </td>
              </tr>
            )}
            {rows.map((c) => (
              <tr key={c.id} className="border-b border-space-border/50 last:border-0">
                <td className="px-4 py-3 font-mono text-xs">{c.rif}</td>
                <td className="px-4 py-3">
                  <Link href={`/admin/clientes/${c.id}`} className="font-medium text-bone hover:text-indigo-bright">
                    {c.name}
                  </Link>
                  {c.legal_name && <p className="text-xs text-muted">{c.legal_name}</p>}
                </td>
                <td className="px-4 py-3 text-muted">
                  {c.email ?? '—'}
                  {c.phone && <p className="text-xs">{c.phone}</p>}
                </td>
                <td className="px-4 py-3">{c.licenses.length}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${c.active ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-zinc-400/30 bg-zinc-500/15 text-zinc-400'}`}>
                    {c.active ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">{fmtDate(c.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
