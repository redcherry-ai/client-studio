'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setFileVisibilityAction } from '@/app/projects/actions';
import { formatBytes, formatDateTime } from '@/lib/labels';
import type { ProjectFile } from '@/lib/projects';
import { BundleDownload } from './bundle-download';
import { FileIcon } from './file-icon';
import { FileUploader } from './file-uploader';
import { RemoveFileButton } from './remove-file-button';
import { Badge, SelectField, buttonStyles, cn } from './ui';

const ORDER = ['client_document', 'deliverable', 'source', 'request_attachment', 'message_attachment', 'working_file', 'proof', 'feedback'];
const LABELS: Record<string, string> = {
  client_document: 'Client-Facing Documents', deliverable: 'Final Deliverables', source: 'Client Source Files',
  request_attachment: 'From the original request', message_attachment: 'Discussion attachments',
  working_file: 'Red Cherry Working Files (Internal)', proof: 'Design Proofs', feedback: 'Feedback Attachments',
};

function statusBadge(f: ProjectFile) {
  if (f.status === 'available') return null;
  if (f.status === 'rejected') return <Badge tone="cherry">Rejected by security check</Badge>;
  if (f.status === 'pending_upload') return <Badge tone="attention">Upload not finished</Badge>;
  return <Badge tone="progress">Security check in progress</Badge>;
}

export function ProjectFiles({ projectId, files, admin, currentUserId, maxMb, canUpload }: {
  projectId: string; files: ProjectFile[]; admin: boolean; currentUserId: string; maxMb: number; canUpload: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<'client_document' | 'deliverable' | 'working_file' | 'source'>('client_document');
  const [shared, setShared] = useState(true);
  const groups = ORDER.map((c) => ({ c, items: files.filter((f) => f.category === c) })).filter((g) => g.items.length);

  return (
    <div className="space-y-6">
      {error && <p className="text-sm text-cherry-700">{error}</p>}
      {groups.length === 0 && <p className="text-sm text-ink-soft">No files yet.</p>}
      <BundleDownload projectId={projectId} fileIds={files.filter((f) => f.status === 'available').map((f) => f.id)} />
      {groups.map((g) => (
        <section key={g.c}>
          <h3 className="mb-2 text-sm font-semibold text-ink-soft">{LABELS[g.c] ?? g.c} <span className="font-normal text-ink-faint">({g.items.length})</span></h3>
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {g.items.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-3 p-3" data-testid="project-file">
                <FileIcon filename={f.original_filename} fileId={f.id} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{f.original_filename}</p>
                  <p className="text-xs text-ink-faint">{formatBytes(f.size_bytes)} · {f.uploader?.is_admin ? 'Red Cherry' : (f.uploader?.full_name ?? f.uploader?.email ?? '')} · {formatDateTime(f.created_at)}</p>
                </div>
                {statusBadge(f)}
                {admin && (f.category === 'proof' ? (f.client_visible ? <Badge tone="success">Published</Badge> : <Badge tone="muted">Not published</Badge>) : f.client_visible ? <Badge tone="success">Shared</Badge> : <Badge tone="muted">Internal only</Badge>)}
                {f.status === 'available' && <a href={`/api/files/${f.id}/download`} className="rounded-full px-3 py-1.5 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
                {admin && f.category !== 'working_file' && f.category !== 'proof' && f.status !== 'rejected' && (
                  <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}
                    onClick={() => start(async () => { const r = await setFileVisibilityAction(f.id, !f.client_visible, projectId); setError(r?.ok ? null : r?.message ?? null); router.refresh(); })}>
                    {f.client_visible ? 'Make internal' : 'Share with client'}
                  </button>
                )}
                {(admin || (f.uploaded_by === currentUserId && f.status !== 'available')) && <RemoveFileButton fileId={f.id} filename={f.original_filename} />}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {canUpload && (admin ? (
        <div className="rounded-2xl border border-line bg-paper/50 p-4">
          <p className="mb-3 text-sm font-semibold">Upload files</p>
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField label="Type" name="category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              <option value="client_document">Client-Facing Document</option>
              <option value="deliverable">Final Deliverable</option>
              <option value="working_file">Red Cherry Working File (always internal)</option>
              <option value="source">Source file</option>
            </SelectField>
            <label className="flex items-center gap-2 self-end pb-3 text-sm">
              <input type="checkbox" checked={category !== 'working_file' && shared} disabled={category === 'working_file'} onChange={(e) => setShared(e.target.checked)} />
              Share with the client once the security check passes
            </label>
          </div>
          <FileUploader key={`${category}-${shared}`} projectId={projectId} category={category} clientVisible={category !== 'working_file' && shared} maxMb={maxMb} label="Choose files" />
        </div>
      ) : (
        <FileUploader projectId={projectId} category="source" maxMb={maxMb} label="Upload files for Red Cherry"
          hint={`Logos, photos, copy, reference material — up to ${maxMb} MB each. Every file is virus-checked first.`} />
      ))}
    </div>
  );
}
