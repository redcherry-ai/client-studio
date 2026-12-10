import Link from 'next/link';
import type { ReactNode } from 'react';
import { BRIEFING_METHOD_LABELS, REQUEST_STATUS_LABELS, formatBytes, formatDate, formatDateTime, statusTone, type RequestStatus } from '@/lib/labels';
import type { LoadedRequest, RequestFile } from '@/lib/requests';
import { FileIcon } from './file-icon';
import { RemoveFileButton } from './remove-file-button';
import { Badge, cn } from './ui';

export function RequestStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={statusTone(status)}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {REQUEST_STATUS_LABELS[status as RequestStatus] ?? status}
    </Badge>
  );
}

export const REQUEST_STEPS = [
  { key: 'details', label: 'Project information' },
  { key: 'questions', label: 'About this job' },
  { key: 'brief', label: 'Share your ideas' },
  { key: 'files', label: 'Supporting files' },
  { key: 'review', label: 'Review & submit' },
] as const;
export type RequestStep = (typeof REQUEST_STEPS)[number]['key'];

export function Stepper({ requestId, current, missing }: { requestId?: string; current: RequestStep; missing?: Set<string> }) {
  return (
    <nav aria-label="Request steps" className="mb-8">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {REQUEST_STEPS.map((s, i) => {
          const active = s.key === current;
          const inner = (
            <span className={cn('flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm',
              active ? 'border-cherry-200 bg-cherry-50 font-medium text-cherry-800' : 'border-line bg-surface text-ink-soft hover:border-cherry-100')}>
              <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs', active ? 'bg-cherry-700 text-white' : 'bg-paper')}>{i + 1}</span>
              <span className="truncate">{s.label}</span>
              {missing?.has(s.key) && <span className="ml-auto h-2 w-2 shrink-0 rounded-full bg-warn-700" title="Something still needed here" />}
            </span>
          );
          return (
            <li key={s.key} aria-current={active ? 'step' : undefined}>
              {requestId ? <Link href={`/requests/${requestId}/edit?step=${s.key}`}>{inner}</Link> : inner}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function scanLabel(f: RequestFile) {
  if (f.status === 'available') return null;
  if (f.status === 'rejected') return <Badge tone="cherry">Rejected by security check</Badge>;
  if (f.status === 'pending_upload') return <Badge tone="attention">Upload not finished</Badge>;
  return <Badge tone="progress">Security check in progress</Badge>;
}

export function AttachmentList({ files, canRemove, currentUserId, empty = 'No files attached.' }: {
  files: RequestFile[]; canRemove?: boolean; currentUserId?: string; empty?: string;
}) {
  if (files.length === 0) return <p className="text-sm text-ink-soft">{empty}</p>;
  return (
    <ul className="divide-y divide-line">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-3 py-3">
          <FileIcon filename={f.original_filename} fileId={f.id} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{f.original_filename}</p>
            <p className="text-xs text-ink-faint">{formatBytes(f.size_bytes)} · added {formatDateTime(f.created_at)}</p>
          </div>
          {scanLabel(f)}
          {f.status === 'available' && (
            <a href={`/api/files/${f.id}/download`} className="rounded-full px-3 py-1.5 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>
          )}
          {canRemove && (!currentUserId || f.uploaded_by === currentUserId) && <RemoveFileButton fileId={f.id} filename={f.original_filename} />}
        </li>
      ))}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className="grid grid-cols-1 gap-1 border-b border-line py-3 last:border-0 sm:grid-cols-[200px_1fr]">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="whitespace-pre-wrap break-words text-sm">{children}</dd>
    </div>
  );
}

/** Read-only summary of a request's details, brief and creative direction. */
export function BriefSummary({ r, editLinks }: { r: LoadedRequest; editLinks?: boolean }) {
  const q = r.request;
  const edit = (step: RequestStep) => editLinks && (
    <Link href={`/requests/${q.id}/edit?step=${step}`} className="text-sm font-medium text-cherry-700 hover:underline">Edit</Link>
  );
  const direction = [q.preferred_colours, q.avoid_colours, q.style_keywords, q.typography_aesthetic, q.desired_feeling, q.dislikes].some(Boolean);
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-1 flex items-center justify-between"><h3 className="font-semibold">Project information</h3>{edit('details')}</div>
        <dl>
          <Row label="Project name">{q.title}</Row>
          <Row label="Type of design work">{q.category?.name ?? <span className="text-cherry-700">Not chosen</span>}</Row>
          <Row label="Requested deliverables">{q.deliverables ?? <span className="text-cherry-700">Not given</span>}</Row>
          <Row label="How it will be used">{q.intended_use ?? <span className="text-cherry-700">Not given</span>}</Row>
          <Row label="Preferred completion date">{q.preferred_deadline ? `${formatDate(q.preferred_deadline)} (not yet agreed)` : 'No preference'}</Row>
          <Row label="Additional information">{q.additional_notes}</Row>
        </dl>
      </section>
      <section>
        <div className="mb-1 flex items-center justify-between"><h3 className="font-semibold">Creative brief</h3>{edit('brief')}</div>
        <dl>
          <Row label="How ideas are shared">{BRIEFING_METHOD_LABELS[q.briefing_method as keyof typeof BRIEFING_METHOD_LABELS]}</Row>
          <Row label="Description of work">{q.description}</Row>
          {direction && (
            <>
              <Row label="Colours they like">{q.preferred_colours}</Row>
              <Row label="Colours to avoid">{q.avoid_colours}</Row>
              <Row label="Style words">{q.style_keywords}</Row>
              <Row label="Type & look">{q.typography_aesthetic}</Row>
              <Row label="Feeling to create">{q.desired_feeling}</Row>
              <Row label="Designs they dislike">{q.dislikes}</Row>
            </>
          )}
        </dl>
      </section>
    </div>
  );
}

export function RequestThread({ updates }: { updates: LoadedRequest['updates'] }) {
  if (!updates.length) return null;
  const label: Record<string, string> = { info_request: 'Question from Red Cherry', client_reply: 'Reply', decision: 'Decision', moodboard_revision: 'Mood board updated' };
  return (
    <ol className="space-y-3">
      {updates.map((u) => {
        const author = u.author as { full_name: string | null; email: string; is_admin: boolean } | null;
        return (
          <li key={u.id} className={cn('rounded-xl border p-3 text-sm', author?.is_admin ? 'border-cherry-100 bg-cherry-50/50' : 'border-line bg-surface')}>
            <p className="text-xs text-ink-faint">{label[u.kind] ?? u.kind} · {author?.is_admin ? 'Red Cherry' : (author?.full_name ?? author?.email ?? '')} · {formatDateTime(u.created_at)}</p>
            {u.body && <p className="mt-1 whitespace-pre-wrap">{u.body}</p>}
          </li>
        );
      })}
    </ol>
  );
}
