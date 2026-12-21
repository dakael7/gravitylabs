import { createClient } from '@/app/lib/supabase/server';
import type { Operator } from '../lib';
import { fmtDate, ROLE_LABELS } from '../lib';
import { OperadoresManager } from './OperadoresManager';
import { InviteForm } from './InviteForm';


export default async function OperadoresPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: me } = user
    ? await supabase.from('operators').select('role').eq('id', user.id).single()
    : { data: null };
  if (me?.role !== 'admin') {
    return (
      <div className="glass-card p-8 text-center text-sm text-muted">
        Solo los administradores pueden gestionar operadores.
      </div>
    );
  }

  const { data } = await supabase.from('operators').select('*').order('created_at');
  const operators = (data ?? []) as Operator[];

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Seguridad</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Operadores</h1>
        <p className="mt-1 text-sm text-muted">
          Cada emisión, renovación, extensión o revocación queda atribuida al operador que la ejecutó.
        </p>
      </header>

      <InviteForm />

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-space-border text-left text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3">Operador</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Rol</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3">Alta</th>
              <th className="px-4 py-3">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {operators.map((o) => (
              <tr key={o.id} className="border-b border-space-border/50 last:border-0">
                <td className="px-4 py-3 font-medium text-bone">{o.full_name || '—'}</td>
                <td className="px-4 py-3 text-muted">{o.email}</td>
                <td className="px-4 py-3 text-muted">{ROLE_LABELS[o.role] ?? o.role}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${o.active ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300' : 'border-zinc-400/30 bg-zinc-500/15 text-zinc-400'}`}>
                    {o.active ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">{fmtDate(o.created_at)}</td>
                <td className="px-4 py-3">
                  <OperadoresManager operator={o} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
