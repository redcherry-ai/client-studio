'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, SelectField, buttonStyles, cn, inputStyles } from '@/components/ui';
import {
  addFieldAction, archiveTemplateAction, createTemplateAction, deleteFieldAction, duplicateTemplateAction, moveFieldAction,
  publishTemplateAction, setCategoriesAction, updateFieldAction, updateTemplateAction,
} from './actions';

const TYPES: Array<[string, string]> = [
  ['short_text', 'Short text'], ['long_text', 'Long text'], ['number', 'Number'], ['date', 'Date'], ['dropdown', 'Dropdown (one choice)'],
  ['multiple_choice', 'Multiple choice'], ['checkbox', 'Checkbox'], ['url', 'Website address'], ['file_upload', 'File upload'],
  ['colour', 'Colour'], ['heading', 'Section heading'], ['explanation', 'Explanatory text'],
];
type FieldRow = { id: string; key: string; type: string; label: string; help_text: string | null; required: boolean; visual_optional: boolean; options: string[] };

export function NewTemplateForm() {
  const [state, action] = useActionState<ActionState, FormData>(createTemplateAction, null);
  return (
    <form action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
      <Field id="tpl-name" label="Name" name="name" maxLength={120} required placeholder="e.g. Vehicle signage" />
      <Field id="tpl-desc" label="Description (optional)" name="description" maxLength={1000} />
      <SubmitButton pendingLabel="Creating…">Create template</SubmitButton>
      <div className="sm:col-span-3"><FormMessage state={state} /></div>
    </form>
  );
}

export function TemplateSettingsForm({ id, name, description }: { id: string; name: string; description: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateTemplateAction.bind(null, id), null);
  return (
    <form action={action} className="space-y-3">
      <Field id="tpl-name" label="Name" name="name" defaultValue={name} maxLength={120} required />
      <Field id="tpl-desc" label="Description shown to clients" name="description" defaultValue={description ?? ''} maxLength={1000} />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save</SubmitButton>
    </form>
  );
}

export function TemplateCategoriesForm({ id, categories, selected }: { id: string; categories: Array<{ id: string; name: string }>; selected: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(setCategoriesAction.bind(null, id), null);
  return (
    <form action={action} className="space-y-2">
      {categories.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="category" value={c.id} defaultChecked={selected.includes(c.id)} />{c.name}</label>)}
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save categories</SubmitButton>
    </form>
  );
}

function FieldInputs({ f, idp }: { f?: FieldRow; idp: string }) {
  const [type, setType] = useState(f?.type ?? 'short_text');
  const needsOptions = type === 'dropdown' || type === 'multiple_choice';
  const isText = type === 'heading' || type === 'explanation';
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${idp}-label`} className="mb-1.5 block text-sm font-medium">{type === 'heading' ? 'Heading' : type === 'explanation' ? 'Text to show' : 'Question'}</label>
        <input id={`${idp}-label`} name="label" defaultValue={f?.label} maxLength={300} required className={inputStyles} />
      </div>
      <SelectField label="Answer type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
        {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </SelectField>
      {!isText && <Field id={`${idp}-help`} label="Help text (optional)" name="help_text" defaultValue={f?.help_text ?? ''} maxLength={1000} />}
      {needsOptions && (
        <div className="sm:col-span-2">
          <label htmlFor={`${idp}-options`} className="mb-1.5 block text-sm font-medium">Choices (one per line)</label>
          <textarea id={`${idp}-options`} name="options" rows={4} defaultValue={(f?.options ?? []).join('\n')} className={inputStyles} />
        </div>
      )}
      {!isText && (
        <div className="flex flex-wrap gap-4 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" name="required" defaultChecked={f?.required} />Required</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="visual_optional" defaultChecked={f?.visual_optional} />Optional when the client sends a mood board only</label>
        </div>
      )}
    </div>
  );
}

export function AddFieldForm({ templateId }: { templateId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(addFieldAction.bind(null, templateId), null);
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-line bg-paper/50 p-4" key={state?.ok ? state.message : 'add'} data-testid="add-field-form">
      <FieldInputs idp="new" />
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Adding…">Add question</SubmitButton>
    </form>
  );
}

export function FieldRowEditor({ templateId, f, first, last }: { templateId: string; f: FieldRow; first: boolean; last: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [state, action] = useActionState<ActionState, FormData>(updateFieldAction.bind(null, templateId, f.id), null);
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });
  return (
    <li className="rounded-xl border border-line bg-surface p-3" data-testid="template-field">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 text-sm">
          <span className={cn('font-medium', f.type === 'heading' && 'uppercase tracking-wide text-ink-soft')}>{f.label}</span>
          <span className="ml-2 text-xs text-ink-faint">{TYPES.find(([k]) => k === f.type)?.[1]}{f.required ? ' · required' : ''}{f.visual_optional ? ' · optional for mood-board briefs' : ''}</span>
        </span>
        <button type="button" disabled={pending || first} aria-label={`Move ${f.label} up`} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => moveFieldAction(templateId, f.id, -1))}>↑</button>
        <button type="button" disabled={pending || last} aria-label={`Move ${f.label} down`} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => moveFieldAction(templateId, f.id, 1))}>↓</button>
        <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Edit'}</button>
        <button type="button" disabled={pending} className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => run(() => deleteFieldAction(templateId, f.id))}>Remove</button>
      </div>
      {open && (
        <form action={action} className="mt-3 space-y-3 border-t border-line pt-3">
          <FieldInputs f={f} idp={f.id} />
          <FormMessage state={state} />
          <SubmitButton variant="secondary" pendingLabel="Saving…">Save question</SubmitButton>
        </form>
      )}
    </li>
  );
}

export function TemplateActions({ id, status, isFallback, changed }: { id: string; status: string; isFallback: boolean; changed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionState>(null);
  const run = (fn: () => Promise<ActionState>) => start(async () => { const r = await fn(); setMsg(r); router.refresh(); });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {status !== 'archived' && <button type="button" disabled={pending} className={buttonStyles.primary} onClick={() => run(() => publishTemplateAction(id))}>
          {status === 'published' ? (changed ? 'Publish changes' : 'Publish again') : 'Publish'}</button>}
        <button type="button" disabled={pending} className={buttonStyles.secondary} onClick={() => run(() => duplicateTemplateAction(id))}>Duplicate</button>
        {!isFallback && <button type="button" disabled={pending} className={buttonStyles.ghost} onClick={() => run(() => archiveTemplateAction(id, status !== 'archived'))}>{status === 'archived' ? 'Restore' : 'Archive'}</button>}
      </div>
      <FormMessage state={msg} />
    </div>
  );
}
