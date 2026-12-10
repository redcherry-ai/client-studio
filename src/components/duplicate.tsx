'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { duplicateAction, removeReusedFileAction, repeatProjectAction } from '@/app/requests/duplicate-actions';
import { FileIcon } from './file-icon';
import { FormMessage, SubmitButton, type ActionState } from './form';
import { Field, buttonStyles, cn } from './ui';

export function RequestSimilarWork({ source, idempotencyKey, hasMoodboard, hasFiles }: {
  source: { requestId?: string; projectId?: string }; idempotencyKey: string; hasMoodboard: boolean; hasFiles: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(duplicateAction.bind(null, source, idempotencyKey), null);
  if (!open) return <button type="button" className={buttonStyles.secondary} onClick={() => setOpen(true)}>Request similar work</button>;
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm" data-testid="duplicate-form">
      <p className="font-medium">Start a new request based on this one</p>
      <p className="text-ink-soft">We copy the details, your answers and your Brand Hub assets into a new draft. You can change anything before you submit. Dates are not copied, and approvals and past decisions never carry over.</p>
      {hasMoodboard && <label className="flex items-center gap-2"><input type="checkbox" name="moodboard" defaultChecked />Copy the mood board</label>}
      {hasFiles && <label className="flex items-center gap-2"><input type="checkbox" name="files" defaultChecked />Reuse the supporting files (no need to upload them again)</label>}
      <FormMessage state={state} />
      <div className="flex gap-2">
        <SubmitButton pendingLabel="Creating draft…">Create draft</SubmitButton>
        <button type="button" className={buttonStyles.ghost} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

export function ReusedFiles({ requestId, files, canRemove }: { requestId: string; files: Array<{ id: string; original_filename: string; status: string }>; canRemove: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (files.length === 0) return null;
  return (
    <ul className="space-y-1" data-testid="reused-files">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-2 text-sm">
          <FileIcon filename={f.original_filename} fileId={f.id} />
          <span className="min-w-0 flex-1 truncate">{f.original_filename} <span className="text-ink-faint">· from the earlier request</span></span>
          {f.status === 'available' && <a href={`/api/files/${f.id}/download`} className="rounded-full px-3 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
          {canRemove && <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}
            onClick={() => start(async () => { await removeReusedFileAction(requestId, f.id); router.refresh(); })}>Remove</button>}
        </li>
      ))}
    </ul>
  );
}

export function RepeatProjectForm({ projectId, title }: { projectId: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState<ActionState, FormData>(repeatProjectAction.bind(null, projectId), null);
  if (!open) return <button type="button" className={buttonStyles.secondary} onClick={() => setOpen(true)}>Start a repeat project</button>;
  return (
    <form action={action} className="w-full space-y-3 rounded-2xl border border-line bg-surface p-4 text-sm sm:w-96" data-testid="repeat-form">
      <Field id="repeat-title" label="New project title" name="title" defaultValue={`${title} (repeat)`} maxLength={200} required />
      <p className="text-xs text-ink-faint">Copies the description, brief and current Brand Hub assets. Dates, files, proofs, approvals, notes and team members are not copied.</p>
      <FormMessage state={state} />
      <div className="flex gap-2"><SubmitButton pendingLabel="Creating…">Create project</SubmitButton><button type="button" className={buttonStyles.ghost} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}
