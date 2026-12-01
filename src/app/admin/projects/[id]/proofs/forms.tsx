'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { FileIcon } from '@/components/file-icon';
import { FileUploader } from '@/components/file-uploader';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Badge, Field, SelectField, buttonStyles, cn, inputStyles } from '@/components/ui';
import { formatBytes } from '@/lib/labels';
import {
  addVersionFileAction, addWebsitePageAction, createPackageAction, grantPackageApproverAction, publishAction,
  removeVersionFileAction, saveDraftAction, setFeedbackItemStatusAction, setFeedbackStatusAction, setReviewersAction, setStagingCredentialsAction,
} from './actions';

type Person = { id: string; name: string; role: string };

export function NewPackageForm({ projectId }: { projectId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(createPackageAction.bind(null, projectId), null);
  const [type, setType] = useState(state?.values?.proof_type ?? 'artwork');
  const v = state?.values ?? {};
  return (
    <form action={action} className="space-y-3" data-testid="new-proof-form">
      <SelectField label="What are you sending for review?" name="proof_type" value={type} onChange={(e) => setType(e.target.value)}>
        <option value="artwork">Artwork proof (PDF / images)</option>
        <option value="website_preview">Website preview (staging link)</option>
      </SelectField>
      <Field id="proof-title" label="Title" name="title" required maxLength={200} defaultValue={v.title} hint={type === 'artwork' ? 'e.g. Business card, Menu board' : 'e.g. New website'} />
      <div>
        <label htmlFor="pkg-description" className="mb-1.5 block text-sm font-medium">Description <span className="font-normal text-ink-faint">(optional)</span></label>
        <textarea id="pkg-description" name="description" rows={2} maxLength={5000} defaultValue={v.description} className={inputStyles} />
      </div>
      {type === 'website_preview' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="proof-website-name" label="Website name" name="website_name" maxLength={200} defaultValue={v.website_name} />
          <Field id="proof-staging-origin" label="Staging site" name="staging_origin" type="url" placeholder="https://staging.example.co.nz" defaultValue={v.staging_origin}
            hint="Preview links must be on this site. https only." />
        </div>
      )}
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Creating…">Create proof</SubmitButton>
      <p className="text-xs text-ink-faint">Nothing is visible to the client until you publish a version.</p>
    </form>
  );
}

export function DraftDetailsForm({ projectId, pkgId, website, initial }: {
  projectId: string; pkgId: string; website: boolean;
  initial: { notes: string | null; requested_review_date: string | null; preview_url: string | null; deployment_ref: string | null; source_revision: string | null };
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveDraftAction.bind(null, projectId, pkgId), null);
  const v = { ...Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, x ?? ''])), ...(state?.values ?? {}) } as Record<string, string>;
  return (
    <form action={action} className="space-y-3">
      {website && (
        <>
          <Field label="Preview URL" name="preview_url" type="url" defaultValue={v.preview_url} placeholder="https://staging.example.co.nz/" required />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Deployment / release reference" name="deployment_ref" defaultValue={v.deployment_ref} maxLength={200} required
              hint="The exact build the client is reviewing, e.g. a Vercel deployment id." />
            <Field label="Source revision (optional)" name="source_revision" defaultValue={v.source_revision} maxLength={200} hint="e.g. a git commit" />
          </div>
        </>
      )}
      <div>
        <label htmlFor="draft-notes" className="mb-1.5 block text-sm font-medium">Notes for the client <span className="font-normal text-ink-faint">(shown with this version)</span></label>
        <textarea id="draft-notes" name="notes" rows={3} maxLength={10000} defaultValue={v.notes} className={inputStyles} />
      </div>
      <Field label="Feedback requested by (optional)" name="requested_review_date" type="date" defaultValue={v.requested_review_date} />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save draft</SubmitButton>
    </form>
  );
}

type DraftFile = { file_id: string; file_role: string; name: string; size: number; status: string };

export function DraftFiles({ projectId, pkgId, versionId, website, files, maxMb }: {
  projectId: string; pkgId: string; versionId: string; website: boolean; files: DraftFile[]; maxMb: number;
}) {
  const router = useRouter();
  const [role, setRole] = useState(website ? 'screenshot' : 'artwork');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {files.length === 0 && <p className="text-sm text-ink-soft">No files yet.</p>}
      {files.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {files.map((f) => (
            <li key={f.file_id} className="flex flex-wrap items-center gap-3 p-3" data-testid="draft-file">
              <FileIcon filename={f.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{f.name}</p>
                <p className="text-xs text-ink-faint">{formatBytes(f.size)} · {f.file_role === 'supporting_pdf' ? 'Supporting PDF' : f.file_role === 'screenshot' ? 'Screenshot' : 'Artwork'}</p>
              </div>
              {f.status === 'available' ? <Badge tone="success">Security check passed</Badge>
                : f.status === 'rejected' ? <Badge tone="cherry">Rejected by security check</Badge>
                : <Badge tone="progress">Security check in progress</Badge>}
              <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}
                onClick={() => start(async () => { const r = await removeVersionFileAction(projectId, pkgId, versionId, f.file_id); setError(r?.ok ? null : r?.message ?? null); router.refresh(); })}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-cherry-700">{error}</p>}
      <div className="rounded-2xl border border-line bg-paper/50 p-4">
        <div className="mb-3 max-w-xs">
          <SelectField label="Add as" name="role" value={role} onChange={(e) => setRole(e.target.value)}>
            {!website && <option value="artwork">Artwork</option>}
            {website && <option value="screenshot">Screenshot</option>}
            <option value="supporting_pdf">Supporting PDF</option>
            {website && <option value="artwork">Design file</option>}
          </SelectField>
        </div>
        <FileUploader key={role} projectId={projectId} category="proof" clientVisible={false} maxMb={maxMb} label="Upload proof files"
          hint={`Up to ${maxMb} MB each. Files stay internal until you publish, and must pass the security check first.`}
          onUploaded={async (fileId) => {
            const r = await addVersionFileAction(projectId, pkgId, versionId, fileId, role);
            setError(r?.ok ? null : r?.message ?? null);
          }} />
      </div>
    </div>
  );
}

export function PublishForm({ projectId, pkgId, versionId, idempotencyKey, nextNumber, ready, reason }: {
  projectId: string; pkgId: string; versionId: string; idempotencyKey: string; nextNumber: number; ready: boolean; reason?: string;
}) {
  const [state, action] = useActionState<ActionState, FormData>(publishAction.bind(null, projectId, pkgId, versionId, idempotencyKey), null);
  return (
    <form action={action} className="space-y-2" data-testid="publish-form">
      {reason && !state?.message && <p className="text-sm text-ink-soft">{reason}</p>}
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Publishing…" className={ready ? '' : 'opacity-60'}>Publish version {nextNumber} for client review</SubmitButton>
      <p className="text-xs text-ink-faint">Publishing shares the files with the client, freezes this version and emails the reviewers.</p>
    </form>
  );
}

export function ReviewersForm({ projectId, pkgId, orgId, people, selected }: { projectId: string; pkgId: string; orgId: string; people: Person[]; selected: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(setReviewersAction.bind(null, projectId, pkgId, orgId), null);
  return (
    <form action={action} className="space-y-2">
      <p className="text-sm text-ink-soft">Who should be asked to review? Leave all unticked to ask everyone with access to the project.</p>
      <ul className="space-y-1">
        {people.map((p) => (
          <li key={p.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reviewer" value={p.id} defaultChecked={selected.includes(p.id)} />{p.name} <span className="text-ink-faint">· {p.role}</span></label></li>
        ))}
      </ul>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save reviewers</SubmitButton>
    </form>
  );
}

export function GrantApproverForm({ projectId, pkgId, orgId, people }: { projectId: string; pkgId: string; orgId: string; people: Person[] }) {
  const [state, action] = useActionState<ActionState, FormData>(grantPackageApproverAction.bind(null, projectId, pkgId, orgId), null);
  if (people.length === 0) return null;
  return (
    <form action={action} className="mt-3 space-y-2">
      <div className="flex gap-2">
        <label htmlFor="approver" className="sr-only">Person</label>
        <select id="approver" name="userId" className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-sm">
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <SubmitButton variant="secondary" pendingLabel="…">Allow to approve</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function StagingCredentialsForm({ projectId, pkgId, saved }: { projectId: string; pkgId: string; saved: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(setStagingCredentialsAction.bind(null, projectId, pkgId), null);
  return (
    <form action={action} className="space-y-3" key={state?.ok ? 'saved' : 'form'} autoComplete="off">
      <p className="text-sm text-ink-soft">{saved ? 'A staging login is saved (encrypted). Enter new details to replace it.' : 'If the staging site is password-protected, store the login here. It is encrypted and never emailed.'}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Username" name="username" autoComplete="off" maxLength={200} />
        <Field label="Password" name="password" type="password" autoComplete="new-password" maxLength={500} required />
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">{saved ? 'Replace staging login' : 'Save staging login'}</SubmitButton>
    </form>
  );
}

export function WebsitePageForm({ projectId, pkgId, orgId }: { projectId: string; pkgId: string; orgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addWebsitePageAction.bind(null, projectId, pkgId, orgId), null);
  return (
    <form action={action} className="space-y-2" key={state?.ok ? `p-${Date.now()}` : 'page'}>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field id="page-title" label="Page name" name="title" defaultValue={state?.values?.title} maxLength={200} placeholder="About us" />
        <Field id="page-path" label="Path" name="path" defaultValue={state?.values?.path} maxLength={500} placeholder="/about-us" />
        <SubmitButton variant="secondary" pendingLabel="…">Add page</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

const NEXT: Record<string, Array<[string, string]>> = {
  submitted: [['acknowledged', 'Acknowledge'], ['in_progress', 'Mark in progress'], ['resolved', 'Mark resolved']],
  acknowledged: [['in_progress', 'Mark in progress'], ['resolved', 'Mark resolved']],
  in_progress: [['resolved', 'Mark resolved']],
  resolved: [['in_progress', 'Reopen']],
  superseded: [],
};

/** Status buttons for one feedback submission (or one website item when itemId is given). */
export function FeedbackStatusButtons({ projectId, pkgId, feedbackId, itemId, status, small }: {
  projectId: string; pkgId: string; feedbackId?: string; itemId?: string; status: string; small?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const options = NEXT[status] ?? [];
  if (options.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {options.map(([s, label]) => (
        <button key={s} type="button" disabled={pending} className={cn(s === 'resolved' && !small ? buttonStyles.secondary : buttonStyles.ghost, 'px-2.5 py-1 text-xs')}
          onClick={() => start(async () => {
            const r = itemId ? await setFeedbackItemStatusAction(projectId, pkgId, itemId, s) : await setFeedbackStatusAction(projectId, pkgId, feedbackId!, s);
            setError(r?.ok ? null : r?.message ?? null);
            router.refresh();
          })}>
          {small && s === 'resolved' ? 'Resolve item' : label}
        </button>
      ))}
      {error && <span className="text-xs text-cherry-700">{error}</span>}
    </span>
  );
}
