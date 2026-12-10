import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PortalFrame } from '@/components/portal-frame';
import { Card, Notice, PageHeader, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatBytes } from '@/lib/labels';
import { loadPreviews } from '@/lib/proofs';
import { authoriseTextRead } from '@/lib/files/download';
import { isRenderedPreview } from '@/lib/files/types';
import { parseCsv, readTextHead } from '@/lib/files/text-preview';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Preview' };

/**
 * Preview of a file (PDF pages, images, TXT/CSV), opened from its file icon. Looked up AS THE USER, so Row
 * Level Security decides visibility exactly as for downloads; another
 * organisation's file is simply not found. PDF pages are images rendered by the
 * scan worker after the virus check (never the PDF itself); images are only
 * shown in <img>; text is read on the server and shown escaped. Nothing from a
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
  const isRendered = isRenderedPreview(file.original_filename);
  const isImage = /\.(jpe?g|png|webp)$/i.test(file.original_filename);
  const textKind = /\.csv$/i.test(file.original_filename) ? 'csv' : /\.txt$/i.test(file.original_filename) ? 'txt' : null;
  const preview = released && isRendered ? (await loadPreviews(supabase, [file.id])).get(file.id) : undefined;
  let text: { text: string; truncated: boolean } | null = null;
  if (released && textKind) {
    const decision = await authoriseTextRead(supabase, createAdminClient(), file.id);
    text = decision.ok ? await readTextHead(decision.url) : null;
  }
  const download = released ? <a href={`/api/files/${file.id}/download`} className={buttonStyles.secondary}>Download</a> : null;

  let body: React.ReactNode;
  if (!released) body = <Notice>{file.status === 'rejected' ? 'This file was rejected by the security check and cannot be opened.' : 'This file is still being security-checked. Try again in a moment.'}</Notice>;
  else if (isImage) {
    body = (
      <a href={`/api/files/${file.id}/preview`} target="_blank" rel="noopener" className="block" data-testid="preview-image-link">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed image URL; not optimisable */}
        <img src={`/api/files/${file.id}/preview`} alt={file.original_filename} data-testid="preview-image"
          className="mx-auto max-h-[80vh] w-auto max-w-full rounded-xl border border-line bg-[repeating-conic-gradient(#f3f1ee_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] object-contain" />
      </a>
    );
  } else if (textKind) {
    if (!text) body = <Notice>This file could not be read for a preview. Download it to view.</Notice>;
    else if (textKind === 'csv') {
      const { rows, more } = parseCsv(text.text);
      const width = Math.max(0, ...rows.map((r) => r.length));
      body = (
        <div className="space-y-2">
          <div className="max-h-[75vh] overflow-auto rounded-xl border border-line">
            <table className="min-w-full border-collapse text-left text-xs" data-testid="preview-table">
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={i === 0 ? 'sticky top-0 bg-paper font-semibold' : 'odd:bg-white even:bg-paper/40'}>
                    {Array.from({ length: width }, (_, j) => <td key={j} className="max-w-[24rem] whitespace-pre-wrap break-words border-b border-r border-line px-2 py-1 align-top">{r[j] ?? ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(more || text.truncated) && <p className="text-xs text-ink-faint">Showing the first {rows.length} rows. Download the file to see it all.</p>}
        </div>
      );
    } else {
      body = (
        <div className="space-y-2">
          <pre className="max-h-[75vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-paper/40 p-4 font-mono text-xs leading-relaxed" data-testid="preview-text">{text.text}</pre>
          {text.truncated && <p className="text-xs text-ink-faint">Showing the start of the file. Download it to see it all.</p>}
        </div>
      );
    }
  }
  else if (!isRendered) body = <Notice>There is no preview for this file type. Download it to view.</Notice>;
  else if (preview?.status === 'ready' && preview.pages.length > 0) {
    body = (
      <div className="space-y-4" data-testid="preview-pages">
        {preview.pages.map((n) => (
          <figure key={n} className="space-y-1">
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed image URL; not optimisable */}
            <img src={`/api/files/${file.id}/preview?page=${n}`} alt={`${file.original_filename}, page ${n}`} loading={n <= 2 ? 'eager' : 'lazy'} data-testid="preview-page"
              className="w-full rounded-xl border border-line bg-white shadow-sm" />
            {(isPdf || (preview.page_count ?? 1) > 1) && <figcaption className="text-center text-xs text-ink-faint">Page {n}{preview.page_count ? ` of ${preview.page_count}` : ''}</figcaption>}
          </figure>
        ))}
        {preview.page_count && preview.page_count > preview.pages.length && (
          <Notice>Showing the first {preview.pages.length} of {preview.page_count} pages. Download the file to see them all.</Notice>
        )}
      </div>
    );
  } else if (preview?.status === 'failed' || preview?.status === 'unsupported') {
    body = <Notice>A preview could not be made for this file. Download it to view.</Notice>;
  } else {
    body = <div data-testid="preview-pending"><Notice>The page preview is being prepared. Refresh this page in a minute, or download the file now.</Notice></div>;
  }

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="Preview" title={file.original_filename}
        description={<span className="text-sm text-ink-soft">{formatBytes(file.size_bytes)} · Previews are for checking only; download the file for full quality and print-accurate colour.</span>}
        actions={download} />
      <Card className="mx-auto max-w-4xl p-3 sm:p-5">{body}</Card>
    </PortalFrame>
  );
}
