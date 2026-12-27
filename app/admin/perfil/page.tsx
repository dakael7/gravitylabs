import { redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { TotpEnroll } from './TotpEnroll';
import { FirmaForm } from './FirmaForm';
import { PerfilForm } from './PerfilForm';
import { ROLE_LABELS } from '../lib';


export default async function PerfilPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [{ data: operator }, { data: aal }, { data: factors }] = await Promise.all([
    supabase.from('operators').select('*').eq('id', user.id).single(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);

  const totp = factors?.totp ?? [];
  const verified = totp.filter((f) => f.status === 'verified');
  const aal2 = aal?.currentLevel === 'aal2';

  return (
    <div className="max-w-2xl space-y-6">
      <header>
        <p className="overline">Seguridad</p>
        <h1 className="font-display mt-1 text-3xl font-bold text-bone">Mi perfil</h1>
      </header>

      <div className="glass-card p-5">
        <h2 className="overline mb-3">Operador</h2>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Nombre</dt><dd className="text-bone">{operator?.full_name || '—'}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Email</dt><dd className="text-bone">{operator?.email ?? user.email}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Rol</dt><dd className="text-bone">{operator?.role ? (ROLE_LABELS[operator.role as keyof typeof ROLE_LABELS] ?? operator.role) : '—'}</dd></div>
          <div className="flex justify-between">
            <dt className="text-muted">Segundo factor</dt>
            <dd className={aal2 ? 'text-emerald-300' : 'text-amber-300'}>
              {aal2 ? 'Verificado en esta sesión (AAL2)' : 'No verificado en esta sesión'}
            </dd>
          </div>
        </dl>
      </div>

      <PerfilForm
        firstName={operator?.first_name ?? ''}
        lastName={operator?.last_name ?? ''}
        fullName={operator?.full_name ?? ''}
        jobTitle={operator?.job_title ?? ''}
      />

      <TotpEnroll verifiedCount={verified.length} />

      <FirmaForm
        signaturePath={operator?.signature_path ?? null}
        jobTitle={operator?.job_title ?? 'Administración de Licencias'}
      />
    </div>
  );
}
