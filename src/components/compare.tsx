import { CompareSwitcher } from './compare-switcher';
import { FileIcon } from './file-icon';
import { Badge, Card, buttonStyles, cn, inputStyles } from './ui';
import { formatBytes, formatDateTime } from '@/lib/labels';
import { REVIEW_STATUS_LABELS, type FilePreview, type Version, type VersionFile } from '@/lib/proofs';

const IMAGE = /\.(jpe?g|png|webp)$/i;
const PDF = /\.pdf$/i;

function FilePreviewBlock({ f, preview }: { f: VersionFile; preview?: FilePreview }) {
  const name = f.original_filename ?? f.file?.original_filename ?? 'File';
  const available = f.file?.status === 'available';
  let body: React.ReactNode;
  if (!available) body = <p className="text-xs text-ink-faint">This file is not available.</p>;
  else if (IMAGE.test(name)) {
    // eslint-disable-next-line @next/next/no-img-element
    body = <img src={`/api/files/${f.file_id}/preview`} alt={`Preview of ${name}`} loading="lazy" className="w-full rounded-lg border border-line bg-paper" />;
  } else if (PDF.test(name) && preview?.status === 'ready' && preview.pages.length > 0) {
    body = (
      <div className="space-y-2">
        {preview.pages.map((n) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={n} src={`/api/files/${f.file_id}/preview?page=${n}`} alt={`${name}, page ${n}`} loading="lazy" data-testid="pdf-page"
            className="w-full rounded-lg border border-line bg-white" />
        ))}
        {preview.page_count && preview.page_count > preview.pages.length && (
          <p className="text-xs text-ink-faint">Showing the first {preview.pages.length} of {preview.page_count} pages. Download the file to see them all.</p>
        )}
      </div>
    );
  } else if (PDF.test(name) && (!preview || preview.status === 'pending' || preview.status === 'processing')) {
    body = <p className="text-xs text-ink-faint" data-testid="preview-pending">Page previews are being prepared. Download the file to view it now.</p>;
  } else {
    body = <p className="text-xs text-ink-faint" data-testid="no-preview">No preview for this file type. Download it to view.</p>;
  }
  return (
    <li className="space-y-2" data-testid="compare-file">
      <div className="flex items-center gap-2 text-sm">
        <FileIcon filename={name} fileId={f.file_id} />
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <span className="text-xs text-ink-faint">{formatBytes(f.size_bytes)}</span>
        {available && <a href={`/api/files/${f.file_id}/download`} className="rounded-full px-3 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
      </div>
      {body}
    </li>
  );
}

/** Small page thumbnails for quick reference (admin proof page). Each opens the full page in a new tab. */
export function PreviewThumbnails({ files, previews, downloads = true }: { files: VersionFile[]; previews: Map<string, FilePreview>; downloads?: boolean }) {
  const sorted = [...files].sort((a, b) => a.sort_order - b.sort_order);
  if (sorted.length === 0) return <p className="text-sm text-ink-faint">No files.</p>;
  return (
    <ul className="space-y-4" data-testid="preview-thumbnails">
      {sorted.map((f) => {
        const name = f.original_filename ?? f.file?.original_filename ?? 'File';
        const available = f.file?.status === 'available';
        const preview = previews.get(f.file_id);
        const thumb = (src: string, alt: string, key?: number) => (
          <a key={key} href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-line bg-white hover:border-cherry-700/40">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} loading="lazy" data-testid="pdf-thumb" className="aspect-[3/4] w-full object-contain" />
          </a>
        );
        let body: React.ReactNode;
        if (!available) body = <p className="text-xs text-ink-faint">This file is not available.</p>;
        else if (IMAGE.test(name)) body = <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{thumb(`/api/files/${f.file_id}/preview`, `Preview of ${name}`)}</div>;
        else if (PDF.test(name) && preview?.status === 'ready' && preview.pages.length > 0) {
          body = (
            <>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{preview.pages.map((n) => thumb(`/api/files/${f.file_id}/preview?page=${n}`, `${name}, page ${n}`, n))}</div>
              {preview.page_count && preview.page_count > preview.pages.length && (
                <p className="mt-1 text-xs text-ink-faint">First {preview.pages.length} of {preview.page_count} pages.</p>
              )}
            </>
          );
        } else if (PDF.test(name) && (!preview || preview.status === 'pending' || preview.status === 'processing')) {
          body = <p className="text-xs text-ink-faint" data-testid="preview-pending">Page previews are being prepared. Refresh in a moment.</p>;
        } else body = <p className="text-xs text-ink-faint">No preview for this file type.</p>;
        return (
          <li key={f.file_id} className="space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <FileIcon filename={name} fileId={f.file_id} />
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              {available && downloads && <a href={`/api/files/${f.file_id}/download`} className="rounded-full px-3 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
            </div>
            {body}
          </li>
        );
      })}
    </ul>
  );
}

function VersionColumn({ v, previews, website }: { v: Version; previews: Map<string, FilePreview>; website: boolean }) {
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold">Version {v.version_number ?? 'draft'}</h2>
        {v.status === 'draft' ? <Badge tone="muted">Draft — not visible to the client</Badge>
          : v.status === 'published' ? <Badge tone="progress">Current</Badge> : <Badge tone="muted">{v.status === 'withdrawn' ? 'Withdrawn' : 'Superseded'}</Badge>}
        {v.status !== 'draft' && <Badge tone="muted">{REVIEW_STATUS_LABELS[v.review_status]}</Badge>}
      </div>
      {v.published_at && <p className="text-xs text-ink-faint">Published {formatDateTime(v.published_at)}</p>}
      <div className="rounded-xl bg-paper/60 p-3 text-sm" data-testid="compare-summary">
        <p className="mb-0.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">What changed</p>
        <p className="whitespace-pre-wrap">{v.change_summary ?? (v.version_number === 1 ? 'First version.' : 'No summary was given for this version.')}</p>
      </div>
      {v.notes && <p className="whitespace-pre-wrap text-sm">{v.notes}</p>}
      {website && (v.preview_url || v.deployment_ref) && (
        <p className="text-xs text-ink-soft">
          {v.deployment_ref && <>Deployment {v.deployment_ref}{v.source_revision ? ` · revision ${v.source_revision}` : ''}</>}
          {v.preview_url && v.status === 'published' && <> · <a href={v.preview_url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="font-medium text-cherry-700 hover:underline">Open the preview ↗</a></>}
        </p>
      )}
      {v.files.length === 0 ? <p className="text-sm text-ink-faint">No files.</p> : (
        <ul className="space-y-4">{[...v.files].sort((a, b) => a.sort_order - b.sort_order).map((f) => <FilePreviewBlock key={f.file_id} f={f} preview={previews.get(f.file_id)} />)}</ul>
      )}
    </Card>
  );
}

/** Compare two versions of a proof. `versions` must already be limited to what the viewer may see. */
export function CompareVersions({ versions, a, b, previews, website, action }: {
  versions: Version[]; a: Version; b: Version; previews: Map<string, FilePreview>; website: boolean; action: string;
}) {
  const label = (v: Version) => `Version ${v.version_number ?? 'draft'}`;
  const option = (v: Version) => <option key={v.id} value={v.id}>{label(v)}{v.status === 'published' ? ' (current)' : v.status === 'draft' ? ' (draft)' : ''}</option>;
  return (
    <div className="space-y-4">
      <form action={action} method="get" className="flex flex-wrap items-end gap-2" data-testid="compare-form">
        <div><label htmlFor="cmp-a" className="mb-1 block text-xs font-medium">Compare</label>
          <select id="cmp-a" name="a" defaultValue={a.id} className={cn(inputStyles, 'py-1.5 text-sm')}>{versions.map(option)}</select></div>
        <div><label htmlFor="cmp-b" className="mb-1 block text-xs font-medium">with</label>
          <select id="cmp-b" name="b" defaultValue={b.id} className={cn(inputStyles, 'py-1.5 text-sm')}>{versions.map(option)}</select></div>
        <button type="submit" className={cn(buttonStyles.secondary, 'text-sm')}>Compare</button>
      </form>
      <CompareSwitcher labels={[label(a), label(b)]}>
        {[<VersionColumn key="a" v={a} previews={previews} website={website} />, <VersionColumn key="b" v={b} previews={previews} website={website} />]}
      </CompareSwitcher>
    </div>
  );
}

/** Picks the two versions to show: the requested ones if visible, else the previous and the latest. */
export function pickPair(versions: Version[], aId?: string, bId?: string): [Version, Version] | null {
  if (versions.length < 2) return null;
  const byId = (id?: string) => versions.find((v) => v.id === id);
  const b = byId(bId) ?? versions[0];
  const a = byId(aId) ?? versions.find((v) => v.id !== b.id)!;
  return (a.version_number ?? 1e9) > (b.version_number ?? 1e9) ? [b, a] : [a, b];
}
