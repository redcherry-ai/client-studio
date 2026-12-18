import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { publicUrl } from '@/lib/public-origin';
import type { Database } from './database.types';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './public-env';

const PUBLIC_PATHS = ['/login', '/forgot-password', '/auth/', '/invite/', '/privacy', '/api/outbox/', '/api/version'];
const MFA_PATH = '/login/mfa';

function isPublic(pathname: string) {
  return pathname === '/' || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));
}

/**
 * Runs before every matched request: refreshes the Supabase session cookie,
 * and sends signed-out visitors to /login. (The MFA step-up redirect happens
 * in the data access layer, src/lib/auth/dal.ts.)
 *
 * This is a convenience gate only. Authorisation is enforced again in every
 * page / server action (src/lib/auth/dal.ts) and by Row Level Security.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  // Do not run code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const { pathname } = request.nextUrl;

  const redirectTo = (path: string, withNext = true) => {
    const url = publicUrl(path, request.nextUrl.origin);
    if (withNext) url.searchParams.set('next', pathname);
    const r = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  };

  if (!claims) {
    if (!isPublic(pathname) && pathname !== MFA_PATH) return redirectTo('/login');
    return response;
  }

  return response;
}
