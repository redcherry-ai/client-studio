import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PortalFrame } from '@/components/portal-frame';
import { Card, Notice, PageHeader, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatBytes } from '@/lib/labels';
import { loadPreviews } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Preview' };

/**
 * Page preview of a PDF, opened from any PDF icon. Looked up AS THE USER, so Row
 * Level Security decides visibility exactly as for downloads; another
 * organisation's file is simply not found. Pages are images rendered by the
 * scan worker after the virus check, never the PDF itself, so nothing from the
 * file runs in the portal.
 */
export default async function FilePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: file } = await supabase.from('project_files')
    .select('id, original_filename, size_bytes, status, scan_status').eq('id', id).is('deleted_at', null).maybeSingle();
  if (!file) notFound();
  const released = file.status === 'available' && file.scan_status === 'clean';
  const isPdf = /\.pdf$/i.test(file.original_filename);
  const preview = released && isPdf ? (await loadPreviews(supabase, [file.id])).get(file.id) : undefined;
  const download = released ? <a href={`/api/files/${file.id}/download`} className={buttonStyles.secondary}>Download</a> : null;

  let body: React.ReactNode;
  if (!released) body = <Notice>{file.status === 'rejected' ? 'This file was rejected by the security check and cannot be opened.' : 'This file is still being security-checked. Try again in a moment.'}</Notice>;
  else if (!isPdf) body = <Notice>There is no page preview for this file type. Download it to view.</Notice>;
  else if (preview?.status === 'ready' && preview.pages.length > 0) {
    body = (
      <div className="space-y-4" data-testid="preview-pages">
        {preview.pages.map((n) => (
          <figure key={n} className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed image URL; not optimisable */}
            <img src={`/api/files/${file.id}/preview?page=${n}`} alt={`${file.original_filename}, page ${n}`} loading={n <= 2 ? 'eager' : 'lazy'} data-testid="preview-page"
              className="w-full rounded-xl border border-line bg-white shadow-sm" />
            <figcaption className="text-center text-xs text-ink-faint">Page {n}{preview.page_count ? ` of ${preview.page_count}` : ''}</figcaption>
          </figure>
        ))}
        {preview.page_count && preview.page_count > preview.pages.length && (
          <Notice>Showing the first {preview.pages.length} of {preview.page_count} pages. Download the file to see them all.</Notice>
        )}
      </div>
    );
  } else if (preview?.status === 'failed' || preview?.status === 'unsupported') {
    body = <Notice>A preview could not be made for this PDF. Download it to view.</Notice>;
  } else {
    body = <div data-testid="preview-pending"><Notice>The page preview is being prepared. Refresh this page in a minute, or download the file now.</Notice></div>;
  }

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="Preview" title={file.original_filename}
        description={<span className="text-sm text-ink-soft">{formatBytes(file.size_bytes)} · Previews are for checking only; download the file for print-accurate colour.</span>}
        actions={download} />
      <Card className="mx-auto max-w-4xl p-3 sm:p-5">{body}</Card>
    </PortalFrame>
  );
}
