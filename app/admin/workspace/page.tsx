import { createClient } from '@/app/lib/supabase/server';
import { WorkspaceClient } from './WorkspaceClient';

export default async function WorkspacePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Colaboración</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Workspace</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Chats, cuadernos y notas del equipo. Todo es privado por defecto — compártelo
          cuando quieras colaborar. Entrophy también puede leer y crear contenido aquí.
        </p>
      </header>
      <WorkspaceClient meId={user?.id ?? ''} />
    </div>
  );
}
