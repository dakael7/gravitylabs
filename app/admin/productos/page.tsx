import { createClient } from '@/app/lib/supabase/server';
import { ProductosManager } from './ProductosManager';
import type { Operator, Product } from '../lib';

export default async function ProductosPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: products }, { data: me }] = await Promise.all([
    supabase.from('products').select('*').order('name'),
    user
      ? supabase.from('operators').select('role').eq('id', user.id).single()
      : Promise.resolve({ data: null }),
  ]);

  const role = ((me as Pick<Operator, 'role'> | null)?.role ?? 'operator') as Operator['role'];

  return (
    <div className="space-y-6">
      <header>
        <p className="overline">Catálogo</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Productos</h1>
        <p className="mt-1 text-sm text-muted">
          Softwares licenciables del ecosistema Gravity Labs. Cada licencia queda
          amarrada a un producto: una licencia de un software no puede activarse en otro.
        </p>
      </header>
      <ProductosManager products={(products ?? []) as Product[]} isAdmin={role === 'admin'} />
    </div>
  );
}
