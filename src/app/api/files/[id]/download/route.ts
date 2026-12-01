import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/dal';
import { authoriseDownload } from '@/lib/files/download';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** GET /api/files/:id/download → 303 to a 60-second signed URL, or 404. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const { id } = await params;
  const decision = await authoriseDownload(await createClient(), createAdminClient(), id);
  if (!decision.ok) {
    // Same response whether the file does not exist or belongs to someone else.
    return NextResponse.json({ error: decision.reason === 'not_released' ? 'not_available_yet' : 'not_found' }, { status: 404 });
  }
  return NextResponse.redirect(decision.url, { status: 303, headers: { 'Cache-Control': 'no-store' } });
}
