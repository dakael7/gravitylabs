import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { getQuote } from '../../../actions';
import { NuevaCotizacionForm } from '../../nueva/NuevaCotizacionForm';
import type { Client, Product } from '../../../lib';

export default async function EditarCotizacionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const data = await getQuote(id);
  if (!data) notFound();
  const { quote } = data;
  if (quote.status === 'won' || quote.status === 'lost') {
    redirect(`/admin/cotizaciones/${id}`);
  }

  const [{ data: clients }, { data: products }] = await Promise.all([
    supabase.from('clients').select('id, rif, name, legal_name').eq('active', true).order('name'),
    supabase.from('products').select('*').eq('active', true).order('name'),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/admin/cotizaciones/${id}`} className="text-sm text-muted hover:text-bone">
          ← {quote.quote_number}
        </Link>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Editar cotización</h1>
        <p className="mt-1 text-sm text-muted">
          Los cambios actualizan los totales y reinician la validez según los días indicados.
        </p>
      </header>
      <NuevaCotizacionForm
        clients={(clients ?? []) as Pick<Client, 'id' | 'rif' | 'name' | 'legal_name'>[]}
        products={(products ?? []) as Product[]}
        mode="edit"
        initial={data}
      />
    </div>
  );
}
