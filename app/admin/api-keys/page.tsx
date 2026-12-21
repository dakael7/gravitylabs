import { createClient } from '@/app/lib/supabase/server';
import { ApiKeysManager } from './ApiKeysManager';


interface ApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export default async function ApiKeysPage() {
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
        Solo los administradores pueden gestionar claves de API.
      </div>
    );
  }

  const { data } = await supabase
    .from('api_keys')
    .select('id, name, key_prefix, scopes, active, last_used_at, created_at')
    .order('created_at', { ascending: false });

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Integración</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">API de validación</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Claves para que <strong className="text-bone">VELVET Prices</strong> consulte vigencia,
          límites y estado de licencias contra la edge function{' '}
          <code className="rounded bg-space-deep px-1.5 py-0.5 font-mono text-xs">validate-license</code>.
          La clave en claro solo se muestra una vez al crearla.
        </p>
      </header>

      <ApiKeysManager keys={(data ?? []) as ApiKeyRow[]} />
    </div>
  );
}
