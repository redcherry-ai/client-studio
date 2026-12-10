'use client';

import { ChecklistFields, submitKeepingValues } from '@/components/checklist';
import type { ChecklistVersion } from '@/lib/checklists';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { FileIcon } from '@/components/file-icon';
import { FileUploader } from '@/components/file-uploader';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Badge, Field, Notice, SelectField, buttonStyles, cn, inputStyles } from '@/components/ui';
import { formatBytes } from '@/lib/labels';
import {
  addVersionFileAction, addWebsitePageAction, createPackageAction, grantPackageApproverAction, publishAction,
  internalApprovalAction, publishFinalFilesAction, recordApprovalAction, removeVersionFileAction, saveDraftAction, setFeedbackItemStatusAction, setLaunchCheckAction, setLaunchStatusAction, setFeedbackStatusAction, setReviewersAction, setStagingCredentialsAction, setProofChecklistsAction,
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
        <option value="concept_selection">Design concepts (client chooses a direction)</option>
      </SelectField>
      <Field id="proof-title" label="Title" name="title" required maxLength={200} defaultValue={v.title} hint={type === 'artwork' ? 'e.g. Business card, Menu board' : type === 'concept_selection' ? 'e.g. Label design concepts' : 'e.g. New website'} />
      <div>
        <label htmlFor="pkg-description" className="mb-1.5 block text-sm font-medium">Description <span className="font-normal text-ink-faint">(optional)</span></label>
        <textarea id="pkg-description" name="description" rows={2} maxLength={5000} defaultValue={v.description} className={inputStyles} />
      </div>
      {type === 'website_preview' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="proof-website-name" label="Website name" name="website_name" maxLength={200} defaultValue={v.website_name} />
          <Field id="proof-staging-origin" label="Staging site" name="staging_origin" type="url" placeholder="https://staging.example.co.nz" defaultValue={v.staging_origin}
            hint="Preview links must be on this site. https only." />
        </div>
      )}
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Creating…">Create proof</SubmitButton>
      <p className="text-xs text-ink-faint">Nothing is visible to the client until you publish{type === 'concept_selection' ? ' the concepts' : ' a version'}.</p>
    </form>
  );
}

export function DraftDetailsForm({ projectId, pkgId, website, initial, earlier }: {
  projectId: string; pkgId: string; website: boolean; earlier?: number | null;
  initial: { change_summary: string | null; notes: string | null; requested_review_date: string | null; preview_url: string | null; deployment_ref: string | null; source_revision: string | null };
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveDraftAction.bind(null, projectId, pkgId), null);
  const v = { ...Object.fromEntries(Object.entries(initial).map(([k, x]) => [k, x ?? ''])), ...(state?.values ?? {}) } as Record<string, string>;
  return (
    <form action={action} className="space-y-3">
      {website && (
        <>
          <Field label="Preview URL" name="preview_url" type="url" defaultValue={v.preview_url} placeholder="https://staging.example.co.nz/" required />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Deployment / release reference" name="deployment_ref" defaultValue={v.deployment_ref} maxLength={200} required
              hint="The exact build the client is reviewing, e.g. a Vercel deployment id." />
            <Field label="Source revision (optional)" name="source_revision" defaultValue={v.source_revision} maxLength={200} hint="e.g. a git commit" />
          </div>
        </>
      )}
      {earlier ? (
        <div>
          <label htmlFor="draft-change-summary" className="mb-1.5 block text-sm font-medium">What changed since version {earlier} <span className="font-normal text-ink-faint">(shown to the client when comparing versions)</span></label>
          <textarea id="draft-change-summary" name="change_summary" rows={3} maxLength={2000} defaultValue={v.change_summary}
            placeholder="e.g. Larger date, new hero photo, logo moved to the top left" className={inputStyles} />
        </div>
      ) : null}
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
              <FileIcon filename={f.name} fileId={f.file_id} />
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
    <form action={action} className="space-y-2" key={state?.ok ? `p-${state.message}` : 'page'}>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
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

export function RecordApprovalForm({ projectId, pkgId, versionId, versionNumber, idempotencyKey }: {
  projectId: string; pkgId: string; versionId: string; versionNumber: number; idempotencyKey: string;
}) {
  const [state, action] = useActionState<ActionState, FormData>(recordApprovalAction.bind(null, projectId, pkgId, versionId, idempotencyKey), null);
  const [iso, setIso] = useState('');
  if (state?.ok) return <Notice tone="success">{state.message}</Notice>;
  const v = state?.values ?? {};
  return (
    <form action={action} className="space-y-3" data-testid="record-approval-form">
      <p className="text-sm text-ink-soft">For an approval of version {versionNumber} the client gave outside the portal. It is recorded in your name and shown to the client as recorded by Red Cherry.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="How did it come in?" name="channel" defaultValue={v.channel ?? 'email'}>
          <option value="email">Email</option><option value="phone">Phone call</option><option value="in_person">In person</option><option value="other">Other</option>
        </SelectField>
        <Field id="approval-contact" label="From whom (name and role)" name="contact" defaultValue={v.contact} maxLength={200} required />
        <div>
          <label htmlFor="approval-received" className="mb-1.5 block text-sm font-medium">Received</label>
          <input id="approval-received" type="datetime-local" required className={inputStyles} onChange={(e) => setIso(e.target.value ? new Date(e.target.value).toISOString() : '')} />
          <input type="hidden" name="received_at" value={iso} />
        </div>
        <Field id="approval-notes" label="Evidence / notes" name="notes" defaultValue={v.notes} maxLength={5000} placeholder="e.g. Email from Mere, 2:14pm: “All good, go ahead”" />
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Recording…">Record client approval</SubmitButton>
    </form>
  );
}

export function InternalApprovalForm({ projectId, pkgId, versionId, versionNumber, declaration, idempotencyKey, completes, summary, checklist }: {
  projectId: string; pkgId: string; versionId: string; versionNumber: number; declaration: { version: string; body: string }; idempotencyKey: string; completes: boolean;
  checklist?: ChecklistVersion | null;
  summary: { organisation: string; project: string; proof: string; files: string[]; deployment?: string | null };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(internalApprovalAction.bind(null, projectId, pkgId, versionId, declaration.version, idempotencyKey), null);
  if (state?.ok) return <Notice tone="success">{state.message}</Notice>;
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-3" data-testid="internal-approval-form">
      <p className="text-sm text-ink-soft">{completes ? 'This project does not need client sign-off, so your approval completes the proof.' : 'This project needs client sign-off. Your approval is recorded separately and does not replace the client’s.'}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl border border-line bg-surface p-3 text-sm">
        <dt className="text-ink-soft">Client</dt><dd>{summary.organisation}</dd>
        <dt className="text-ink-soft">Project</dt><dd>{summary.project}</dd>
        <dt className="text-ink-soft">Proof</dt><dd>{summary.proof}</dd>
        <dt className="text-ink-soft">Version</dt><dd><strong>Version {versionNumber}</strong> (current)</dd>
        {summary.deployment && <><dt className="text-ink-soft">Deployment</dt><dd className="break-all">{summary.deployment}</dd></>}
        {summary.files.length > 0 && <><dt className="text-ink-soft">Files</dt><dd><ul>{summary.files.map((f) => <li key={f} className="break-all">{f}</li>)}</ul></dd></>}
        <dt className="text-ink-soft">Approval type</dt><dd><strong>Red Cherry Internal Approval</strong></dd>
      </dl>
      {checklist && <ChecklistFields name={checklist.name} items={checklist.items} />}
      <blockquote className="rounded-xl bg-paper/70 p-3 text-sm text-ink-soft">{declaration.body}</blockquote>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" className="mt-1" /><span>I approve version {versionNumber} on behalf of Red Cherry.</span></label>
      <FormMessage state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonStyles.secondary}>{pending ? 'Approving…' : 'Confirm internal approval'}</button>
    </form>
  );
}

/** Which approval checklists this proof uses. Frozen onto each version when it is published. */
export function ProofChecklistsForm({ projectId, pkgId, client, internal, options, defaults }: {
  projectId: string; pkgId: string; client: string | null; internal: string | null;
  options: Array<{ id: string; name: string; audience: string }>; defaults: { client: string | null; internal: string | null };
}) {
  const [state, action] = useActionState<ActionState, FormData>(setProofChecklistsAction.bind(null, projectId, pkgId), null);
  const pick = (aud: 'client' | 'internal', value: string | null, label: string) => (
    <SelectField label={label} name={aud} defaultValue={value ?? ''}>
      <option value="">{defaults[aud] ? `Category default (${defaults[aud]})` : 'None'}</option>
      {options.filter((o) => o.audience === aud).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </SelectField>
  );
  return (
    <form action={action} className="space-y-3" data-testid="proof-checklists-form">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {pick('client', client, 'Client approval checklist')}
        {pick('internal', internal, 'Red Cherry checklist')}
      </div>
      <p className="text-xs text-ink-faint">The checklists are fixed onto the version when you publish it; changing them later only affects the next version.</p>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save checklists</SubmitButton>
    </form>
  );
}

export function LaunchChecklist({ projectId, pkgId, checks, locked }: { projectId: string; pkgId: string; checks: Array<{ id: string; label: string; is_done: boolean }>; locked: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [done, setDone] = useState<Record<string, boolean>>(() => Object.fromEntries(checks.map((c) => [c.id, c.is_done])));
  const [error, setError] = useState<string | null>(null);
  const toggle = (id: string, value: boolean) => {
    setDone((d) => ({ ...d, [id]: value })); // show the tick at once; revert if saving fails
    start(async () => {
      const r = await setLaunchCheckAction(projectId, pkgId, id, value);
      if (!r?.ok) { setDone((d) => ({ ...d, [id]: !value })); setError(r?.message ?? 'Not saved.'); } else setError(null);
      router.refresh();
    });
  };
  return (
    <>
      <ul className="space-y-1 text-sm" data-testid="launch-checklist">
        {checks.map((c) => (
          <li key={c.id}>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={done[c.id] ?? c.is_done} disabled={locked} className="mt-1" onChange={(e) => toggle(c.id, e.target.checked)} />
              {c.label}
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-xs text-cherry-700">{error}</p>}
    </>
  );
}

export function LaunchStatusForm({ projectId, pkgId, status, approved, checklistDone, liveUrl }: {
  projectId: string; pkgId: string; status: 'not_ready' | 'ready_for_launch' | 'launched'; approved: boolean; checklistDone: boolean; liveUrl: string | null;
}) {
  const next = status === 'not_ready' ? 'ready_for_launch' : 'launched';
  const [state, action] = useActionState<ActionState, FormData>(setLaunchStatusAction.bind(null, projectId, pkgId, next), null);
  const [undoState, undo] = useActionState<ActionState, FormData>(setLaunchStatusAction.bind(null, projectId, pkgId, 'not_ready'), null);
  if (status === 'launched') return <p className="text-sm">Live at <a href={liveUrl ?? '#'} target="_blank" rel="noopener noreferrer" className="text-cherry-700 hover:underline">{liveUrl}</a></p>;
  return (
    <div className="space-y-3">
      {status === 'not_ready' && !approved && <p className="text-sm text-ink-soft">Launch readiness opens once the website is approved.</p>}
      {status === 'not_ready' && approved && !checklistDone && <p className="text-sm text-ink-soft">Tick every checklist item to mark it ready for launch.</p>}
      <form action={action} className="space-y-2" data-testid="launch-form">
        {status === 'ready_for_launch' && <Field id="live-url" label="Live address" name="live_url" type="url" placeholder="https://www.example.co.nz" defaultValue={state?.values?.live_url} required />}
        <FormMessage state={state} />
        {(status === 'ready_for_launch' || (approved && checklistDone)) && (
          <SubmitButton variant={status === 'ready_for_launch' ? 'primary' : 'secondary'} pendingLabel="Saving…">{status === 'ready_for_launch' ? 'Mark as launched' : 'Mark ready for launch'}</SubmitButton>
        )}
      </form>
      {status === 'ready_for_launch' && <form action={undo}><FormMessage state={undoState} /><button className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}>Not ready after all</button></form>}
    </div>
  );
}

export function FinalFilesForm({ projectId, pkgId, idempotencyKey, unsent, maxMb }: {
  projectId: string; pkgId: string; idempotencyKey: string; maxMb: number;
  unsent: Array<{ id: string; name: string; size: number; status: string }>;
}) {
  const [state, action] = useActionState<ActionState, FormData>(publishFinalFilesAction.bind(null, projectId, pkgId, idempotencyKey), null);
  const ready = unsent.filter((f) => f.status === 'available');
  return (
    <div className="space-y-4">
      <FileUploader projectId={projectId} category="deliverable" clientVisible={false} maxMb={maxMb} testId="uploader-final" label="Upload final files"
        hint={`Print-ready PDFs, web images, source files — up to ${maxMb} MB each. They stay internal until you send them.`} />
      {unsent.length > 0 && (
        <form action={action} className="space-y-3" data-testid="final-files-form">
          <p className="text-sm font-medium">Ready to send</p>
          <ul className="space-y-1">
            {unsent.map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="file" value={f.id} defaultChecked={f.status === 'available'} disabled={f.status !== 'available'} id={`final-${f.id}`} />
                <label htmlFor={`final-${f.id}`} className="flex min-w-0 flex-1 items-center gap-2">
                  <FileIcon filename={f.name} fileId={f.id} /><span className="truncate">{f.name}</span><span className="text-xs text-ink-faint">{formatBytes(f.size)}</span>
                </label>
                {f.status === 'available' ? <Badge tone="success">Security check passed</Badge> : f.status === 'rejected' ? <Badge tone="cherry">Rejected</Badge> : <Badge tone="progress">Security check in progress</Badge>}
              </li>
            ))}
          </ul>
          <Field id="final-note" label="Note for the client (optional)" name="note" maxLength={2000} placeholder="e.g. Print-ready PDF for the printer, PNGs for social media" />
          <FormMessage state={state} />
          {ready.length > 0 && <SubmitButton pendingLabel="Sending…">Send final files to the client</SubmitButton>}
          <p className="text-xs text-ink-faint">The client team gets one email for the whole set. Files are not attached to emails.</p>
        </form>
      )}
    </div>
  );
}
