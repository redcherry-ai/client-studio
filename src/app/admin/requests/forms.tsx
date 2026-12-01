'use client';

import { useActionState } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, SelectField, inputStyles } from '@/components/ui';
import { PRIORITY_LABELS } from '@/lib/labels';
import { acceptRequestAction, declineRequestAction, requestInfoAction } from './actions';

export function AcceptForm({ requestId, title, categoryId, categories }: { requestId: string; title: string; categoryId: string | null; categories: Array<{ id: string; name: string }> }) {
  const [state, action] = useActionState<ActionState, FormData>(acceptRequestAction.bind(null, requestId), null);
  return (
    <form action={action} className="space-y-3">
      <Field label="Project title" name="title" defaultValue={title} required />
      <SelectField label="Category" name="category_id" defaultValue={categoryId ?? ''}>
        <option value="">Keep the client&apos;s choice</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <SelectField label="Priority" name="priority" defaultValue="normal">
        {Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </SelectField>
      <Field label="Agreed completion date (optional)" name="agreed_completion_date" type="date" />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Accepting…" className="w-full">Accept job and create project</SubmitButton>
      <p className="text-xs text-ink-faint">The original request, its files and mood board are kept and linked to the new project. Repeating this never creates a second project.</p>
    </form>
  );
}

export function InfoForm({ requestId }: { requestId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(requestInfoAction.bind(null, requestId), null);
  return (
    <form action={action} className="space-y-3" key={state?.ok ? 'sent' : 'form'}>
      <label htmlFor="info-message" className="block text-sm font-medium">Question for the client</label>
      <textarea id="info-message" name="message" rows={3} maxLength={10000} className={inputStyles} required />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Sending…" className="w-full">Request more information</SubmitButton>
    </form>
  );
}

export function DeclineForm({ requestId }: { requestId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(declineRequestAction.bind(null, requestId), null);
  return (
    <form action={action} className="space-y-3" onSubmit={(e) => { if (!confirm('Decline this request? The client will be told.')) e.preventDefault(); }}>
      <label htmlFor="decline-note" className="block text-sm font-medium">Explanation for the client (optional)</label>
      <textarea id="decline-note" name="note" rows={2} maxLength={2000} className={inputStyles} />
      <FormMessage state={state} />
      <SubmitButton variant="danger" pendingLabel="Declining…" className="w-full">Decline job</SubmitButton>
    </form>
  );
}
