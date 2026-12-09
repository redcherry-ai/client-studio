import { publicUrl } from '@/lib/public-origin';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: 'local' });
  return NextResponse.redirect(publicUrl('/login', request.nextUrl.origin), { status: 303 });
}
