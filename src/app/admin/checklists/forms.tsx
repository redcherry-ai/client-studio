'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, SelectField, buttonStyles, cn } from '@/components/ui';
import {
  addItemAction, archiveChecklistAction, createChecklistAction, deleteItemAction, duplicateChecklistAction, moveItemAction,
  publishChecklistAction, setCategoryDefaultsAction, updateChecklistAction, updateItemAction,
} from './actions';

type Item = { id: string; label: string; notes: string | null; required: boolean; allow_na: boolean; na_reason_required: boolean };

export function NewChecklistForm() {
  const [state, action] = useActionState<ActionState, FormData>(createChecklistAction, null);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
      <Field id="cl-name" label="Name" name="name" maxLength={120} required placeholder="e.g. Signage approval checklist" />
      <SelectField label="Completed by" name="audience" defaultValue="client">
        <option value="client">The client’s approver</option>
        <option value="internal">Red Cherry (internal)</option>
      </SelectField>
      <SubmitButton pendingLabel="Creating…">Create checklist</SubmitButton>
      <div className="sm:col-span-3"><FormMessage state={state} /></div>
    </form>
  );
}

export function ChecklistSettingsForm({ id, name, description }: { id: string; name: string; description: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateChecklistAction.bind(null, id), null);
  return (
    <form action={action} className="space-y-3">
      <Field id="cl-name" label="Name" name="name" defaultValue={name} maxLength={120} required />
      <Field id="cl-desc" label="Description (for Red Cherry)" name="description" defaultValue={description ?? ''} maxLength={1000} />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}

function ItemInputs({ i, idp }: { i?: Item; idp: string }) {
  const [na, setNa] = useState(i?.allow_na ?? false);
  return (
    <div className="space-y-3">
      <Field id={`${idp}-label`} label="Item" name="label" defaultValue={i?.label} maxLength={300} required />
      <Field id={`${idp}-notes`} label="Guidance (optional)" name="notes" defaultValue={i?.notes ?? ''} maxLength={1000} />
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" name="required" defaultChecked={i?.required ?? true} />Required</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="allow_na" checked={na} onChange={(e) => setNa(e.target.checked)} />Can be marked not applicable</label>
        {na && <label className="flex items-center gap-2"><input type="checkbox" name="na_reason_required" defaultChecked={i?.na_reason_required} />Reason required when not applicable</label>}
      </div>
    </div>
  );
}

export function AddItemForm({ id }: { id: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addItemAction.bind(null, id), null);
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? state.message : 'add'} data-testid="add-item-form">
      <ItemInputs idp="new" />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add item</SubmitButton>
    </form>
  );
}

export function ItemRow({ id, item, first, last }: { id: string; item: Item; first: boolean; last: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [state, action] = useActionState<ActionState, FormData>(updateItemAction.bind(null, id, item.id), null);
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });
  const flags = [item.required ? 'required' : 'optional', item.allow_na && (item.na_reason_required ? 'N/A with reason' : 'N/A allowed')].filter(Boolean).join(' · ');
  return (
    <li className="rounded-xl border border-line bg-surface p-3" data-testid="checklist-row">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm"><span className="font-medium">{item.label}</span><span className="ml-2 text-xs text-ink-faint">{flags}</span></span>
        <button type="button" disabled={pending || first} aria-label={`Move ${item.label} up`} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => moveItemAction(id, item.id, -1))}>↑</button>
        <button type="button" disabled={pending || last} aria-label={`Move ${item.label} down`} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => moveItemAction(id, item.id, 1))}>↓</button>
        <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Edit'}</button>
        <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => deleteItemAction(id, item.id))}>Remove</button>
      </div>
      {open && (
        <form action={action} className="mt-3 space-y-3 border-t border-line pt-3">
          <ItemInputs i={item} idp={item.id} />
          <FormMessage state={state} />
          <SubmitButton variant="secondary" pendingLabel="Saving…">Save item</SubmitButton>
        </form>
      )}
    </li>
  );
}

export function ChecklistActions({ id, status, changed }: { id: string; status: string; changed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>(null);
  const run = (fn: () => Promise<ActionState>) => start(async () => { const r = await fn(); setMsg(r); router.refresh(); });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status !== 'archived' && <button type="button" disabled={pending} className={buttonStyles.primary} onClick={() => run(() => publishChecklistAction(id))}>
          {status === 'published' ? (changed ? 'Publish changes' : 'Publish again') : 'Publish'}</button>}
        <button type="button" disabled={pending} className={buttonStyles.secondary} onClick={() => run(() => duplicateChecklistAction(id))}>Duplicate</button>
        <button type="button" disabled={pending} className={buttonStyles.ghost} onClick={() => run(() => archiveChecklistAction(id, status !== 'archived'))}>{status === 'archived' ? 'Restore' : 'Archive'}</button>
      </div>
      <FormMessage state={msg} />
    </div>
  );
}

export function CategoryDefaultsForm({ categories, options, current }: {
  categories: Array<{ id: string; name: string }>; options: Array<{ id: string; name: string; audience: string }>;
  current: Array<{ category_id: string; audience: string; template_id: string }>;
}) {
  const [state, action] = useActionState<ActionState, FormData>(setCategoryDefaultsAction, null);
  const value = (c: string, a: string) => current.find((d) => d.category_id === c && d.audience === a)?.template_id ?? '';
  return (
    <form action={action} className="space-y-3" data-testid="category-defaults-form">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead><tr className="text-left text-xs text-ink-faint"><th className="py-1 pr-3 font-medium">Category</th><th className="py-1 pr-3 font-medium">Client checklist</th><th className="py-1 font-medium">Red Cherry checklist</th></tr></thead>
          <tbody className="divide-y divide-line">
            {categories.map((c) => (
              <tr key={c.id}>
                <td className="py-2 pr-3">{c.name}</td>
                {(['client', 'internal'] as const).map((a) => (
                  <td key={a} className="py-2 pr-3">
                    <select name={`${a}_${c.id}`} defaultValue={value(c.id, a)} aria-label={`${c.name}: ${a === 'client' ? 'client' : 'Red Cherry'} checklist`} className="w-full rounded-lg border border-line bg-surface px-2 py-1.5">
                      <option value="">None</option>
                      {options.filter((o) => o.audience === a).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save defaults</SubmitButton>
    </form>
  );
}
