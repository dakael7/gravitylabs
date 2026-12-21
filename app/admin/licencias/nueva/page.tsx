import { createClient } from '@/app/lib/supabase/server';
import { NuevaLicenciaForm } from './NuevaLicenciaForm';
import type { Client, Operator, Product } from '../../lib';


export default async function NuevaLicenciaPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: clients }, { data: products }, { data: me }] = await Promise.all([
    supabase
      .from('clients')
      .select('id, rif, name, legal_name')
      .eq('active', true)
      .order('name'),
    supabase.from('products').select('*').eq('active', true).order('name'),
    user
      ? supabase.from('operators').select('role').eq('id', user.id).single()
      : Promise.resolve({ data: null }),
  ]);

  const role = ((me as Pick<Operator, 'role'> | null)?.role ?? 'operator') as Operator['role'];
  const isAdmin = role === 'admin';

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Licencias</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">
          {isAdmin ? 'Emitir licencia' : 'Solicitar licencia'}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {isAdmin
            ? 'La emisión y firma requiere confirmación con tu código TOTP (Authenticator).'
            : 'Tu solicitud quedará pendiente hasta que un administrador la apruebe.'}
        </p>
      </header>
      <NuevaLicenciaForm
        clients={(clients ?? []) as Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>[]}
        products={(products ?? []) as Product[]}
        role={role}
      />
    </div>
  );
}
