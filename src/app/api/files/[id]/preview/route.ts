import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/dal';
import { authorisePreview } from '@/lib/files/download';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/** GET /api/files/:id/preview → 303 to a short-lived signed image URL (images only), or 404. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const { id } = await params;
  const decision = await authorisePreview(await createClient(), createAdminClient(), id);
  if (!decision.ok) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.redirect(decision.url, { status: 303, headers: { 'Cache-Control': 'private, max-age=240' } });
}
