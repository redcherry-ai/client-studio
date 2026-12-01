import Link from 'next/link';
import { FileIcon } from './file-icon';
import { Badge, StatusBadge } from './ui';
import { formatBytes, formatDate, formatDateTime } from '@/lib/labels';
import { PROOF_STATUS_LABELS, REVIEW_STATUS_LABELS, currentOf, draftOf, type ProofPackage, type Version } from '@/lib/proofs';

const proofTone = (s: string) => (s === 'approved' ? 'success' : s === 'draft' || s === 'archived' ? 'muted' : 'attention') as 'success' | 'muted' | 'attention';

export function ProofStatusBadge({ status }: { status: keyof typeof PROOF_STATUS_LABELS }) {
  return <Badge tone={proofTone(status)}>{PROOF_STATUS_LABELS[status] ?? status}</Badge>;
}

/** Project page list: one row per proof package. */
export function ProofPackageList({ packages, projectId, admin }: { packages: ProofPackage[]; projectId: string; admin: boolean }) {
  if (packages.length === 0) return <p className="text-sm text-ink-soft">{admin ? 'No proofs yet.' : 'Nothing to review yet. We’ll email you when a proof is ready.'}</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      {packages.map((p) => {
        const current = currentOf(p);
        const draft = admin ? draftOf(p) : null;
        const body = (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{p.title} <span className="font-normal text-ink-faint">· {p.proof_type === 'website_preview' ? 'Website preview' : 'Artwork'}</span></p>
              <p className="text-xs text-ink-faint">
                {current ? `Version ${current.version_number} · published ${formatDate(current.published_at)}` : 'Not published yet'}
                {draft && ` · draft of version ${Math.max(0, ...p.versions.map((v) => v.version_number ?? 0)) + 1} in progress`}
              </p>
            </div>
            <ProofStatusBadge status={p.status} />
          </>
        );
        return (
          <li key={p.id} data-testid="proof-package">
            {admin
              ? <Link href={`/admin/projects/${projectId}/proofs/${p.id}`} className="flex flex-wrap items-center gap-3 p-3 hover:bg-paper/60">{body}</Link>
              : <div className="space-y-3 p-3"><div className="flex flex-wrap items-center gap-3">{body}</div>{current && <VersionDetails v={current} website={p.proof_type === 'website_preview'} />}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function VersionDetails({ v, website }: { v: Version; website: boolean }) {
  return (
    <div className="space-y-2">
      {v.notes && <p className="whitespace-pre-wrap rounded-xl bg-paper/60 p-3 text-sm">{v.notes}</p>}
      {v.requested_review_date && v.status === 'published' && <p className="text-xs text-ink-soft">Feedback requested by {formatDate(v.requested_review_date)}</p>}
      {website && v.preview_url && (
        <p className="text-sm">
          <a href={v.preview_url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="font-medium text-cherry-700 hover:underline">Open the preview ↗</a>
        </p>
      )}
      {v.files.length > 0 && (
        <ul className="space-y-1">
          {v.files.map((f) => (
            <li key={f.file_id} className="flex items-center gap-2 text-sm">
              <FileIcon filename={f.original_filename ?? ''} />
              <span className="min-w-0 flex-1 truncate">{f.original_filename}</span>
              <span className="text-xs text-ink-faint">{formatBytes(f.size_bytes)}</span>
              <a href={`/api/files/${f.file_id}/download`} className="rounded-full px-3 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Published versions, newest first. Every version stays available for reference. */
export function VersionHistory({ versions, website, admin }: { versions: Version[]; website: boolean; admin: boolean }) {
  const published = versions.filter((v) => v.status !== 'draft');
  if (published.length === 0) return <p className="text-sm text-ink-soft">No versions published yet.</p>;
  return (
    <ol className="space-y-4">
      {published.map((v) => (
        <li key={v.id} className="rounded-xl border border-line bg-surface p-4" data-testid="version">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="font-semibold">Version {v.version_number}</p>
            {v.status === 'published' ? <Badge tone="progress">Current</Badge> : <Badge tone="muted">{v.status === 'withdrawn' ? 'Withdrawn' : 'Superseded'}</Badge>}
            <StatusBadge status={v.review_status === 'awaiting_review' ? 'awaiting_client_review' : v.review_status} />
            <span className="text-xs text-ink-faint">
              Published {formatDateTime(v.published_at)}{admin && v.publisher ? ` by ${v.publisher.full_name ?? v.publisher.email}` : ''}
            </span>
          </div>
          {website && (v.deployment_ref || v.source_revision) && (
            <p className="mb-2 text-xs text-ink-soft">Deployment {v.deployment_ref}{v.source_revision ? ` · revision ${v.source_revision}` : ''}</p>
          )}
          <VersionDetails v={v} website={website} />
          {admin && v.files.some((f) => f.sha256) && (
            <details className="mt-2 text-xs text-ink-faint"><summary className="cursor-pointer">Checksums</summary>
              <ul className="mt-1 space-y-0.5 font-mono">{v.files.map((f) => <li key={f.file_id} className="break-all">{f.original_filename}: {f.sha256}</li>)}</ul>
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}

export const reviewLabel = (s: keyof typeof REVIEW_STATUS_LABELS) => REVIEW_STATUS_LABELS[s];
