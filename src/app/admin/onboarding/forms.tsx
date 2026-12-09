'use client';

import { useActionState, useState } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { cn, inputStyles } from '@/components/ui';
import { addItemAction, assignOnboardingAction, createTemplateAction } from './actions';

export function CreateTemplateForm() {
  const [state, action] = useActionState<ActionState, FormData>(createTemplateAction, null);
  return (
    <form action={action} className="space-y-3">
      <div><label htmlFor="ob-name" className="mb-1.5 block text-sm font-medium">Name</label><input id="ob-name" name="name" required maxLength={200} className={inputStyles} /></div>
      <div><label htmlFor="ob-desc" className="mb-1.5 block text-sm font-medium">Description (optional)</label><textarea id="ob-desc" name="description" rows={2} maxLength={2000} className={inputStyles} /></div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Create checklist</SubmitButton>
    </form>
  );
}

export function AddItemForm({ templateId }: { templateId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addItemAction.bind(null, templateId), null);
  const [kind, setKind] = useState('task');
  return (
    <form action={action} className="space-y-2 rounded-xl border border-dashed border-line p-3" data-testid="add-onboarding-item">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px]">
        <input aria-label="Item title" name="title" required maxLength={200} placeholder="e.g. Upload your logo" className={cn(inputStyles, 'text-sm')} />
        <select aria-label="Item type" name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className={cn(inputStyles, 'text-sm')}>
          <option value="task">Task</option><option value="upload">Upload to Brand Hub</option><option value="confirm">Read and confirm</option>
        </select>
      </div>
      {kind === 'upload' && (
        <select aria-label="Brand Hub section" name="brand_section" className={cn(inputStyles, 'text-sm')}>
          <option value="logo">Logos</option><option value="guideline">Brand guidelines</option><option value="imagery">Photography and imagery</option>
          <option value="font">Fonts</option><option value="approved_creative">Approved creative</option><option value="other">Other</option>
        </select>
      )}
      <textarea aria-label="Help text" name="help_text" rows={2} maxLength={2000} placeholder="Help text for the client (optional)" className={cn(inputStyles, 'text-sm')} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="required" defaultChecked />Needed (untick to make it optional)</label>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add item</SubmitButton>
    </form>
  );
}

export function AssignOnboardingForm({ orgId, templates }: { orgId: string; templates: Array<{ id: string; name: string }> }) {
  const [state, action] = useActionState<ActionState, FormData>(assignOnboardingAction.bind(null, orgId), null);
  if (templates.length === 0) return <p className="text-sm text-ink-soft">Create a checklist under Set-up → Onboarding checklists first.</p>;
  return (
    <form action={action} className="space-y-2">
      <select aria-label="Checklist" name="template" className={cn(inputStyles, 'text-sm')}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Give this client the checklist</SubmitButton>
    </form>
  );
}
