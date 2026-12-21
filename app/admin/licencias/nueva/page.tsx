import { createClient } from '@/app/lib/supabase/server';
import { NuevaLicenciaForm } from './NuevaLicenciaForm';
import type { Client } from '../../lib';


export default async function NuevaLicenciaPage() {
  const supabase = await createClient();
  const { data: clients } = await supabase
    .from('clients')
    .select('id, rif, name, legal_name')
    .eq('active', true)
    .order('name');

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Licencias</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Emitir licencia</h1>
        <p className="mt-1 text-sm text-muted">
          La emisión y firma requiere confirmación con tu código TOTP (Authenticator).
        </p>
      </header>
      <NuevaLicenciaForm clients={(clients ?? []) as Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>[]} />
    </div>
  );
}
