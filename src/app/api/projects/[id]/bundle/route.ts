import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/dal';
import { BUNDLE_MAX_BYTES, BUNDLE_MAX_FILES, authoriseBundle, manifestText } from '@/lib/files/bundle';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const noStore = { 'Cache-Control': 'no-store' };

/** POST /api/projects/:id/bundle {fileIds} → signed links grouped into ZIP parts, checked file by file. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'unauthorised' }, { status: 401, headers: noStore });
  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });
  const body = (await request.json().catch(() => null)) as { fileIds?: unknown } | null;
  const fileIds = Array.isArray(body?.fileIds) ? body.fileIds.filter((x): x is string => typeof x === 'string') : [];
  if (fileIds.length === 0) return NextResponse.json({ error: 'no_files', message: 'Choose some files first.' }, { status: 400, headers: noStore });

  const supabase = await createClient();
  const { data: project } = await supabase.from('projects').select('id, title, reference').eq('id', id).maybeSingle();
  if (!project) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: noStore });

  const { plan, links } = await authoriseBundle(supabase, createAdminClient(), id, fileIds, user.isAdmin);
  if (plan.too_large || !links) {
    return NextResponse.json({
      error: 'too_large',
      message: `That is more than one download can hold (${BUNDLE_MAX_FILES} files or ${Math.round(BUNDLE_MAX_BYTES / 1024 ** 3)} GB). Choose fewer files, or download them in groups.`,
    }, { status: 413, headers: noStore });
  }
  if (plan.parts.length === 0) return NextResponse.json({ error: 'nothing_available', message: 'None of those files can be downloaded yet.' }, { status: 404, headers: noStore });

  const createdAt = new Date().toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland' }) + ' (NZ time)';
  const base = (project.reference ? `${project.reference} ` : '') + project.title;
  const safeBase = base.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 80) || 'files';
  return NextResponse.json({
    total_bytes: plan.total_bytes,
    excluded: plan.excluded.length,
    parts: plan.parts.map((entries, i) => ({
      filename: plan.parts.length > 1 ? `${safeBase} (part ${i + 1} of ${plan.parts.length}).zip` : `${safeBase}.zip`,
      manifest: manifestText({ project: base, part: i + 1, parts: plan.parts.length, entries, createdAt }),
      files: entries.map((e) => ({ id: e.id, name: e.name, size: e.size, url: links[e.id] })),
    })),
  }, { headers: noStore });
}
