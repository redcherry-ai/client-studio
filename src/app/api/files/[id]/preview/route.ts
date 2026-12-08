import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/dal';
import { authorisePdfPage, authorisePreview } from '@/lib/files/download';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/files/:id/preview → 303 to a short-lived signed image URL (images only), or 404.
 * GET /api/files/:id/preview?page=N → the same for page N of a released proof PDF, once the worker has rendered it.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const { id } = await params;
  const page = request.nextUrl.searchParams.get('page');
  const decision = page !== null
    ? await authorisePdfPage(await createClient(), createAdminClient(), id, /^\d{1,4}$/.test(page) ? Number(page) : -1)
    : await authorisePreview(await createClient(), createAdminClient(), id);
  if (!decision.ok) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return NextResponse.redirect(decision.url, { status: 303, headers: { 'Cache-Control': 'private, max-age=240' } });
}
