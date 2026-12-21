import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getSupabaseEnv } from './env';

// Cliente ligado a la sesión del usuario (respeta RLS).
// Usar en Server Components, Server Actions y Route Handlers.
export async function createClient() {
  // cookies() primero: durante el prerender de `next build` esto marca la
  // ruta como dinámica antes de validar variables de entorno.
  const cookieStore = await cookies();
  const { url, anonKey } = getSupabaseEnv();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Llamado desde un Server Component: el proxy se encarga de refrescar.
        }
      },
    },
  });
}
