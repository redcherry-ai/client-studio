'use client';

import { useActionState } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, SelectField, inputStyles } from '@/components/ui';
import { PRIORITY_LABELS, PROJECT_STATUS_LABELS, STAGE2_SELECTABLE_STATUSES } from '@/lib/labels';
import { addInternalNoteAction, saveProjectAction } from '@/app/projects/actions';

type Option = { id: string; name: string };
type ProjectValues = {
  title?: string; description?: string | null; category_id?: string | null; priority?: string; status?: string;
  requested_completion_date?: string | null; agreed_completion_date?: string | null; assigned_admin_id?: string | null;
};

export function ProjectForm({ projectId, initial, categories, admins, organisations }: {
  projectId: string | null; initial: ProjectValues; categories: Option[]; admins: Option[]; organisations?: Option[];
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveProjectAction.bind(null, projectId), null);
  const v = { ...initial, ...(state?.values ?? {}) } as ProjectValues;
  const reserved = v.status && !STAGE2_SELECTABLE_STATUSES.includes(v.status as never);
  return (
    <form action={action} className="space-y-4">
      {organisations && (
        <SelectField label="Client organisation" name="organisation_id" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {organisations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </SelectField>
      )}
      <Field label="Project title" name="title" defaultValue={v.title ?? ''} required maxLength={200} />
      <div>
        <label htmlFor="description" className="mb-1.5 block text-sm font-medium">Description</label>
        <textarea id="description" name="description" rows={4} defaultValue={v.description ?? ''} maxLength={10000} className={inputStyles} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField label="Category" name="category_id" defaultValue={v.category_id ?? ''}>
          <option value="">Not set</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Priority" name="priority" defaultValue={v.priority ?? 'normal'}>
          {Object.entries(PRIORITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <SelectField label="Status" name="status" defaultValue={v.status ?? 'new_request'}>
          {reserved && <option value={v.status}>{PROJECT_STATUS_LABELS[v.status as keyof typeof PROJECT_STATUS_LABELS]} (set by the artwork workflow)</option>}
          {STAGE2_SELECTABLE_STATUSES.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABELS[s]}</option>)}
        </SelectField>
        <SelectField label="Red Cherry contact" name="assigned_admin_id" defaultValue={v.assigned_admin_id ?? ''}>
          <option value="">Unassigned</option>
          {admins.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </SelectField>
        <Field label="Requested completion date" name="requested_completion_date" type="date" defaultValue={v.requested_completion_date ?? ''} />
        <Field label="Agreed completion date" name="agreed_completion_date" type="date" defaultValue={v.agreed_completion_date ?? ''} />
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">{projectId ? 'Save project' : 'Create project'}</SubmitButton>
      {!projectId && <p className="text-xs text-ink-faint">The client&apos;s managers are emailed that a new project has been set up.</p>}
    </form>
  );
}

export function InternalNoteForm({ projectId }: { projectId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addInternalNoteAction.bind(null, projectId), null);
  return (
    <form action={action} className="space-y-2" key={state?.ok ? `n-${state.message}` : 'note'}>
      <label htmlFor="note-body" className="sr-only">Internal note</label>
      <textarea id="note-body" name="body" rows={3} maxLength={20000} placeholder="Only Red Cherry can see this." className={inputStyles} />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Add internal note</SubmitButton>
    </form>
  );
}
