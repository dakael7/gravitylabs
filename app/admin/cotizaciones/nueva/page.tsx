import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { NuevaCotizacionForm } from './NuevaCotizacionForm';
import type { Client, Product } from '../../lib';

export default async function NuevaCotizacionPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [{ data: clients }, { data: products }] = await Promise.all([
    supabase.from('clients').select('id, rif, name, legal_name').eq('active', true).order('name'),
    supabase.from('products').select('*').eq('active', true).order('name'),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Cotizaciones</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Nueva cotización</h1>
        <p className="mt-1 text-sm text-muted">
          Se crea como borrador. Cuando esté lista, envíala al cliente y descarga el PDF.
        </p>
      </header>
      <NuevaCotizacionForm
        clients={(clients ?? []) as Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>[]}
        products={(products ?? []) as Product[]}
        mode="create"
      />
    </div>
  );
}
