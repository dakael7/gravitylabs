import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseEnv } from '@/app/lib/supabase/env';

// Next.js 16: "middleware" ahora se llama proxy.
// Refresca la sesión de Supabase y protege /admin/*.

interface PendingCookie {
  name: string;
  value: string;
  options?: {
    domain?: string;
    expires?: Date;
    httpOnly?: boolean;
    maxAge?: number;
    path?: string;
    priority?: 'low' | 'medium' | 'high';
    sameSite?: boolean | 'lax' | 'strict' | 'none';
    secure?: boolean;
  };
}

export async function proxy(request: NextRequest) {
  // URL antigua del login: redirigir a la nueva ubicación
  if (request.nextUrl.pathname === '/admin/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });
  const pendingCookies: PendingCookie[] = [];

  // Las cookies refrescadas por Supabase deben copiarse también a las
  // respuestas de redirect, si no la sesión renovada se pierde y genera loops.
  const applyCookies = (res: NextResponse) => {
    pendingCookies.forEach((c) => res.cookies.set(c.name, c.value, c.options));
    return res;
  };

  const { url, anonKey } = getSupabaseEnv();
  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach((c) => {
          pendingCookies.push(c);
          response.cookies.set(c.name, c.value, c.options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAdminPath = request.nextUrl.pathname.startsWith('/admin');
  const isLoginPath = request.nextUrl.pathname === '/login';

  if (isAdminPath && !isLoginPath && !user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.searchParams.set('next', request.nextUrl.pathname);
    return applyCookies(NextResponse.redirect(redirectUrl));
  }

  if (isLoginPath && user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/admin';
    redirectUrl.search = '';
    return applyCookies(NextResponse.redirect(redirectUrl));
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*', '/login'],
};
