'use client';

import Link from 'next/link';
import { useActionState, useState, useTransition } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, Notice, SelectField, buttonStyles, cn, inputStyles } from '@/components/ui';
import { createRequestAction, replyToRequestAction, saveBriefAction, saveBriefingMethodAction, saveDetailsAction, submitRequestAction } from './actions';

type Category = { id: string; name: string };
type Details = { title?: string | null; category_id?: string | null; deliverables?: string | null; intended_use?: string | null; preferred_deadline?: string | null; additional_notes?: string | null };

function TextArea({ label, name, defaultValue, hint, error, rows = 3, required, maxLength }: {
  label: string; name: string; defaultValue?: string | null; hint?: string; error?: string; rows?: number; required?: boolean; maxLength?: number;
}) {
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">{label}{required && <span className="text-cherry-700"> *</span>}</label>
      <textarea id={name} name={name} rows={rows} defaultValue={defaultValue ?? ''} maxLength={maxLength} aria-invalid={!!error} className={inputStyles} />
      {hint && !error && <p className="mt-1.5 text-xs text-ink-faint">{hint}</p>}
      {error && <p className="mt-1.5 text-xs text-cherry-700">{error}</p>}
    </div>
  );
}

/** Step A — Project information (creates the draft when there is no id yet). */
export function DetailsForm({ requestId, initial, categories, organisations, checkDeliverables }: {
  requestId?: string; initial?: Details; categories: Category[]; organisations?: Array<{ id: string; name: string }>;
  /** A copied request: ask the client to re-check quantities. */
  checkDeliverables?: boolean;
}) {
  const action = requestId ? saveDetailsAction.bind(null, requestId) : createRequestAction;
  const [state, formAction] = useActionState<ActionState, FormData>(action, null);
  const v = { ...initial, ...(state?.values ?? {}) } as Details;
  const e = state?.fieldErrors ?? {};
  return (
    <form action={formAction} className="space-y-5">
      {organisations && organisations.length > 1 && (
        <SelectField label="Request for" name="organisation_id">{organisations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</SelectField>
      )}
      <Field label="Project name *" name="title" defaultValue={v.title ?? ''} required maxLength={200} error={e.title} placeholder="e.g. Spring menu flyer" />
      <SelectField label="Type of design work *" name="category_id" defaultValue={v.category_id ?? ''}>
        <option value="">Choose…</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <TextArea label="What do you need us to deliver?" name="deliverables" required defaultValue={v.deliverables} maxLength={10000}
        hint={checkDeliverables ? 'Please check — copied from the earlier request. Are the items and quantities still right?' : 'e.g. A5 double-sided flyer as a print-ready PDF, plus a square version for Instagram.'} error={e.deliverables} />
      <TextArea label="How will the artwork be used?" name="intended_use" required defaultValue={v.intended_use} maxLength={2000}
        hint="e.g. Printed and handed out in store; shared on our social media." error={e.intended_use} rows={2} />
      <Field label="Preferred completion date" name="preferred_deadline" type="date" defaultValue={v.preferred_deadline ?? ''}
        hint="A preference only — Red Cherry will confirm what is achievable." error={e.preferred_deadline} />
      <TextArea label="Anything else we should know?" name="additional_notes" defaultValue={v.additional_notes} maxLength={5000} rows={2} />
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3">
        <SubmitButton pendingLabel="Saving…">{requestId ? 'Save and continue' : 'Save draft and continue'}</SubmitButton>
        {requestId && <button name="next" value="" className={buttonStyles.secondary}>Save draft</button>}
      </div>
      <input type="hidden" name="next" value="questions" />
      <p className="text-xs text-ink-faint">Fields marked * are needed before you submit. Your draft is saved each time you continue.</p>
    </form>
  );
}

type Brief = { briefing_method: 'written' | 'moodboard' | 'both'; description: string | null; preferred_colours: string | null; avoid_colours: string | null;
  style_keywords: string | null; typography_aesthetic: string | null; desired_feeling: string | null; dislikes: string | null };

/** Step B — How would you like to share your ideas? Hidden sections keep their content. */
export function BriefForm({ requestId, initial, moodboard }: { requestId: string; initial: Brief; moodboard: React.ReactNode }) {
  const [state, formAction] = useActionState<ActionState, FormData>(saveBriefAction.bind(null, requestId), null);
  const [method, setMethodState] = useState(initial.briefing_method);
  const [, startSave] = useTransition();
  const setMethod = (m: Brief['briefing_method']) => { setMethodState(m); startSave(async () => { await saveBriefingMethodAction(requestId, m); }); };
  const showWritten = method !== 'moodboard';
  const showBoard = method !== 'written';
  const options: Array<{ value: Brief['briefing_method']; title: string; text: string }> = [
    { value: 'written', title: 'Written brief', text: 'Describe what you have in mind in your own words.' },
    { value: 'moodboard', title: 'Visual mood board', text: 'Show us pictures and links you like. No long description needed.' },
    { value: 'both', title: 'Both', text: 'A short description plus some inspiration — often the clearest brief of all.' },
  ];
  return (
    <div className="space-y-8">
      <form action={formAction} id="brief-form" className="space-y-6">
        <fieldset>
          <legend className="mb-3 text-base font-semibold">How would you like to share your ideas?</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {options.map((o) => (
              <label key={o.value} className={cn('cursor-pointer rounded-2xl border p-4 transition-colors', method === o.value ? 'border-cherry-500 bg-cherry-50' : 'border-line bg-surface hover:border-cherry-200')}>
                <input type="radio" name="briefing_method" value={o.value} checked={method === o.value} onChange={() => setMethod(o.value)} className="sr-only" />
                <span className="block font-medium">{o.title}</span>
                <span className="mt-1 block text-sm text-ink-soft">{o.text}</span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-faint">You can switch at any time — nothing you have already entered is lost.</p>
        </fieldset>

        <div className={cn('space-y-5', !showWritten && 'hidden')}>
          <TextArea label="Describe the work" name="description" defaultValue={initial.description} rows={6} maxLength={20000} required={method !== 'moodboard'}
            hint={method === 'both' ? 'A few sentences is plenty — your mood board will do the rest.' : 'What is it for, who will see it, and what should it say? A few sentences is fine.'}
            error={state?.fieldErrors?.description} />
        </div>

        {/* Creative direction now lives in the editable brief templates (step "About this job").
            Drafts started before templates keep and can still edit their earlier answers here. */}
        {Boolean(initial.preferred_colours || initial.avoid_colours || initial.style_keywords || initial.typography_aesthetic || initial.desired_feeling || initial.dislikes) && (
        <details className="rounded-2xl border border-line bg-surface p-4" open>
          <summary className="cursor-pointer font-medium">Creative direction <span className="font-normal text-ink-faint">(your earlier answers)</span></summary>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextArea label="Colours you'd love to see" name="preferred_colours" defaultValue={initial.preferred_colours} rows={2} maxLength={500} />
            <TextArea label="Colours to avoid" name="avoid_colours" defaultValue={initial.avoid_colours} rows={2} maxLength={500} />
            <TextArea label="A few words for the style" name="style_keywords" defaultValue={initial.style_keywords} rows={2} maxLength={500} hint="e.g. clean, playful, earthy, premium" />
            <TextArea label="Lettering or overall look you like" name="typography_aesthetic" defaultValue={initial.typography_aesthetic} rows={2} maxLength={1000} />
            <TextArea label="What feeling should the finished design create?" name="desired_feeling" defaultValue={initial.desired_feeling} rows={2} maxLength={1000} />
            <TextArea label="Examples or styles you don't like" name="dislikes" defaultValue={initial.dislikes} rows={2} maxLength={2000} />
          </div>
        </details>
        )}
        <FormMessage state={state} />
      </form>

      <section className={cn(!showBoard && 'hidden')} aria-labelledby="mb-heading">
        <h2 id="mb-heading" className="text-base font-semibold">Your mood board</h2>
        <p className="mb-4 mt-1 text-sm text-ink-soft">{method === 'moodboard' ? 'Add at least one image or link. ' : ''}Add pictures you like and tell us what catches your eye. Changes here save straight away.</p>
        {moodboard}
      </section>
      {!showBoard && <p className="text-sm text-ink-faint">Your mood board is kept, just hidden while you have “Written brief” selected.</p>}

      <div className="flex flex-wrap gap-3 border-t border-line pt-6">
        <button form="brief-form" name="next" value="files" className={buttonStyles.primary}>Save and continue</button>
        <button form="brief-form" name="next" value="" className={buttonStyles.secondary}>Save draft</button>
        <button form="brief-form" name="next" value="questions" className={buttonStyles.ghost}>← Back</button>
      </div>
    </div>
  );
}

export function SubmitPanel({ requestId, missing }: { requestId: string; missing: Array<{ step: string; label: string }> }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<(ActionState & { step?: string }) | null>(null);
  return (
    <div className="space-y-4">
      {missing.length > 0 && (
        <Notice tone="error">
          <p className="font-medium">Still needed before you can submit:</p>
          <ul className="mt-1 list-inside list-disc">
            {missing.map((m) => <li key={m.label}><Link className="underline" href={`/requests/${requestId}/edit?step=${m.step}`}>{m.label}</Link></li>)}
          </ul>
        </Notice>
      )}
      {result?.message && (
        <Notice tone="error">{result.message}{result.step && <> <Link className="underline" href={`/requests/${requestId}/edit?step=${result.step}`}>Go there</Link></>}</Notice>
      )}
      <p className="text-sm text-ink-soft">Submitting sends your request to Red Cherry. It does not commit either of us to the work, a price or a date — we will be in touch to confirm.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={buttonStyles.primary} disabled={pending || missing.length > 0}
          onClick={() => start(async () => setResult(await submitRequestAction(requestId)))}>
          {pending ? 'Submitting…' : 'Submit request'}
        </button>
        <Link href="/requests" className={buttonStyles.secondary}>Save draft and finish later</Link>
      </div>
    </div>
  );
}

export function ReplyForm({ requestId, prompt }: { requestId: string; prompt: string }) {
  const [state, action] = useActionState<ActionState, FormData>(replyToRequestAction.bind(null, requestId), null);
  return (
    <form action={action} className="space-y-3" key={state?.ok ? 'sent' : 'reply'}>
      <TextArea label={prompt} name="message" rows={4} maxLength={10000} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Sending…">Send to Red Cherry</SubmitButton>
    </form>
  );
}
