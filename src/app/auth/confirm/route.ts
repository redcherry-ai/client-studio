import type { EmailOtpType } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { publicUrl } from '@/lib/public-origin';
import { safeNextPath } from '@/lib/validation';

/**
 * Landing point for Supabase Auth email links (password recovery, email
 * change). Supports both the PKCE `code` flow and the `token_hash` flow.
 * Only same-site redirects are honoured.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get('next'), '/');
  const supabase = await createClient();

  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;

  let ok = false;
  if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  } else if (tokenHash && type && ['recovery', 'email_change', 'email'].includes(type)) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  }
  return NextResponse.redirect(publicUrl(ok ? next : '/login?error=link', url.origin), { status: 303 });
}
