import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/dal';
import { buildCertificate, certificateFilename, loadCertificateRecord } from '@/lib/certificates';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

/**
 * GET /api/approvals/:id/certificate → the approval certificate PDF, generated
 * from the record for a viewer who may see it (RLS), audited, never cached.
 * Anyone else gets 404.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const { id } = await params;
  const supabase = await createClient();
  const record = await loadCertificateRecord(supabase, id);
  const notFound = new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (!record) return notFound;
  const { error } = await supabase.rpc('record_certificate_download', { p_approval_id: id });
  if (error) return notFound;
  const pdf = await buildCertificate(record);
  return new NextResponse(Buffer.from(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${certificateFilename(record)}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
