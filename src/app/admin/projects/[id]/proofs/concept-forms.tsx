'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { FileIcon } from '@/components/file-icon';
import { FileUploader } from '@/components/file-uploader';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Badge, Field, buttonStyles, cn, inputStyles } from '@/components/ui';
import { formatBytes } from '@/lib/labels';
import {
  addConceptAction, addConceptFileAction, developConceptAction, publishConceptsAction, removeConceptAction, removeConceptFileAction,
  saveConceptSettingsAction, updateConceptAction,
} from './concept-actions';

type Settings = { multiple: boolean; ranking: boolean; changes: boolean; none: boolean; restricted: boolean };
type ConceptRow = {
  id: string; label: string; title: string; description: string | null; rationale: string | null; reference_note: string | null;
  files: Array<{ file_id: string; name: string; size: number; status: string }>;
};

export function ConceptSettingsForm({ projectId, pkgId, s, locked }: { projectId: string; pkgId: string; s: Settings; locked: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(saveConceptSettingsAction.bind(null, projectId, pkgId), null);
  return (
    <form action={action} className="space-y-3 text-sm" data-testid="concept-settings">
      <fieldset disabled={locked} className="space-y-2">
        <label className="flex items-center gap-2"><input type="checkbox" name="multiple" defaultChecked={s.multiple} />Clients may prefer more than one concept</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="ranking" defaultChecked={s.ranking} />Clients may rank the concepts</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="changes" defaultChecked={s.changes} />Clients may request changes to a concept</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="none" defaultChecked={s.none} />Clients may say none of the concepts are suitable</label>
        <p className="pt-1 font-medium">Final selection made by</p>
        <label className="flex items-center gap-2"><input type="radio" name="final" value="approvers" defaultChecked={s.restricted} />Designated approvers only</label>
        <label className="flex items-center gap-2"><input type="radio" name="final" value="anyone" defaultChecked={!s.restricted} />Anyone on the project</label>
      </fieldset>
      {locked ? <p className="text-xs text-ink-faint">Fixed when the concepts were published.</p> : <>
        <FormMessage state={state} />
        <SubmitButton variant="secondary" pendingLabel="Saving…">Save settings</SubmitButton>
      </>}
    </form>
  );
}

function ConceptFields({ c, idp }: { c?: ConceptRow; idp: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field id={`${idp}-title`} label="Title" name="title" defaultValue={c?.title} maxLength={120} required placeholder="e.g. Minimalist" />
      <Field id={`${idp}-ref`} label="Brief or mood board reference (optional)" name="reference_note" defaultValue={c?.reference_note ?? ''} maxLength={1000} />
      <div className="sm:col-span-2">
        <label htmlFor={`${idp}-desc`} className="mb-1.5 block text-sm font-medium">Description</label>
        <textarea id={`${idp}-desc`} name="description" rows={2} maxLength={4000} defaultValue={c?.description ?? ''} className={inputStyles} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`${idp}-why`} className="mb-1.5 block text-sm font-medium">Design rationale (optional)</label>
        <textarea id={`${idp}-why`} name="rationale" rows={2} maxLength={4000} defaultValue={c?.rationale ?? ''} className={inputStyles} />
      </div>
    </div>
  );
}

export function AddConceptForm({ projectId, pkgId }: { projectId: string; pkgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addConceptAction.bind(null, projectId, pkgId), null);
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? state.message : 'add'} data-testid="add-concept-form">
      <ConceptFields idp="new-concept" />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add concept</SubmitButton>
    </form>
  );
}

export function ConceptEditor({ projectId, pkgId, c, maxMb }: { projectId: string; pkgId: string; c: ConceptRow; maxMb: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [state, action] = useActionState<ActionState, FormData>(updateConceptAction.bind(null, projectId, pkgId, c.id), null);
  const run = (fn: () => Promise<ActionState>) => start(async () => { const r = await fn(); setError(r?.ok ? null : r?.message ?? null); router.refresh(); });
  return (
    <li className="rounded-2xl border border-line bg-surface p-4" data-testid="concept-editor">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1"><span className="text-xs font-semibold uppercase tracking-wide text-cherry-700">Concept {c.label}</span>
          <span className="block font-medium">{c.title}</span></span>
        <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Edit'}</button>
        <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => removeConceptAction(projectId, pkgId, c.id))}>Remove</button>
      </div>
      {open && (
        <form action={action} className="mt-3 space-y-3 border-t border-line pt-3">
          <ConceptFields c={c} idp={c.id} />
          <FormMessage state={state} />
          <SubmitButton variant="secondary" pendingLabel="Saving…">Save concept</SubmitButton>
        </form>
      )}
      <ul className="mt-3 space-y-1">
        {c.files.length === 0 && <li className="text-sm text-ink-faint">No files yet.</li>}
        {c.files.map((f) => (
          <li key={f.file_id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="concept-file">
            <FileIcon filename={f.name} fileId={f.file_id} />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <span className="text-xs text-ink-faint">{formatBytes(f.size)}</span>
            {f.status === 'available' ? <Badge tone="success">Security check passed</Badge> : f.status === 'rejected' ? <Badge tone="cherry">Rejected</Badge> : <Badge tone="progress">Security check in progress</Badge>}
            <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => removeConceptFileAction(projectId, pkgId, c.id, f.file_id))}>Remove</button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-cherry-700">{error}</p>}
      <div className="mt-3">
        <FileUploader projectId={projectId} category="proof" clientVisible={false} maxMb={maxMb} label={`Upload files for Concept ${c.label}`} testId={`uploader-concept-${c.label}`}
          hint="Images (JPG, PNG, WEBP) show as previews; PDFs and other files download. Files stay internal until you publish."
          onUploaded={async (fileId) => { const r = await addConceptFileAction(projectId, pkgId, c.id, fileId); setError(r?.ok ? null : r?.message ?? null); }} />
      </div>
    </li>
  );
}

export function PublishConceptsForm({ projectId, pkgId, idempotencyKey, ready, reason, count }: {
  projectId: string; pkgId: string; idempotencyKey: string; ready: boolean; reason?: string; count: number;
}) {
  const [state, action] = useActionState<ActionState, FormData>(publishConceptsAction.bind(null, projectId, pkgId, idempotencyKey), null);
  return (
    <form action={action} className="space-y-3" data-testid="publish-concepts-form">
      <div>
        <label htmlFor="concept-message" className="mb-1.5 block text-sm font-medium">Message for the client (optional)</label>
        <textarea id="concept-message" name="message" rows={2} maxLength={300} className={inputStyles} />
      </div>
      {!ready && reason && <p className="text-sm text-ink-soft">{reason}</p>}
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Publishing…" className={ready ? '' : 'opacity-60'}>Publish {count} concepts for the client</SubmitButton>
      <p className="text-xs text-ink-faint">Once published, the concepts and settings are fixed. The client team is emailed.</p>
    </form>
  );
}

export function DevelopConceptButton({ projectId, pkgId, conceptId, label }: { projectId: string; pkgId: string; conceptId: string; label: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div>
      <button type="button" disabled={pending} className={cn(buttonStyles.secondary, 'w-full text-sm')}
        onClick={() => start(async () => { const r = await developConceptAction(projectId, pkgId, conceptId); if (r?.message) setMsg(r.message); })}>
        {pending ? 'Creating the proof…' : `Develop Concept ${label} into an artwork proof`}
      </button>
      {msg && <p className="mt-1 text-xs text-cherry-700">{msg}</p>}
    </div>
  );
}
