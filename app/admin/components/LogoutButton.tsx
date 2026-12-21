'use client';

import { useRouter } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/client';

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-xs text-muted transition-colors hover:text-bone"
      onClick={async () => {
        await createClient().auth.signOut();
        router.push('/login');
        router.refresh();
      }}
    >
      Cerrar sesión
    </button>
  );
}
