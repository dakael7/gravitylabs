import { createClient } from '@/app/lib/supabase/server';
import { getDebugLogs } from './actions';
import { DebugPanel } from './DebugPanel';

export default async function DebugPage() {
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
        Solo los administradores pueden acceder al panel de debug.
      </div>
    );
  }

  const [logs, { data: operators }] = await Promise.all([
    getDebugLogs().catch(() => []),
    supabase.from('operators').select('id, full_name, email'),
  ]);

  const operatorNames = Object.fromEntries(
    (operators ?? []).map((o) => [o.id, o.full_name || o.email]),
  );

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Sistema</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Debug</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Pruebas de integraciones (Supabase, Vercel Blob, Entrophy) y registro de
          actividad de las herramientas del panel. Los logs se guardan en{' '}
          <code className="rounded bg-space-deep px-1.5 py-0.5 font-mono text-xs">debug_logs</code>.
        </p>
      </header>

      <DebugPanel initialLogs={logs} operatorNames={operatorNames} />
    </div>
  );
}
