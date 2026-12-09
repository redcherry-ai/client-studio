'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { chooseTemplateAction, saveBriefAnswersAction } from '@/app/requests/brief-actions';
import { FileUploader } from './file-uploader';
import { FormMessage, type ActionState } from './form';
import { buttonStyles, cn, inputStyles } from './ui';

type Field = { key: string; type: string; label: string; help_text?: string | null; required: boolean; visual_optional: boolean; options: string[] };

/** Renders template questions. With no requestId it is a read-only preview (template editor). */
export function BriefQuestions({ fields, initial, method, requestId, attachments = [], maxMb = 50, reviewKeys = [] }: {
  fields: Field[]; initial: Record<string, unknown>; method: 'written' | 'moodboard' | 'both'; requestId?: string;
  attachments?: Array<{ id: string; original_filename: string }>; maxMb?: number; reviewKeys?: string[];
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Record<string, unknown>>(initial);
  const [state, setState] = useState<ActionState>(null);
  const [pending, start] = useTransition();
  const [names, setNames] = useState<Record<string, string>>(Object.fromEntries(attachments.map((a) => [a.id, a.original_filename])));
  const set = (k: string, v: unknown) => setAnswers((a) => ({ ...a, [k]: v }));
  const preview = !requestId;
  const visualOnly = method === 'moodboard';
  const submit = (next: string) => {
    if (!requestId) return;
    start(async () => { const r = await saveBriefAnswersAction(requestId, answers, next); setState(r); if (r?.ok) router.refresh(); });
  };

  return (
    <div className="space-y-5" data-testid="brief-questions">
      {fields.map((f) => {
        if (f.type === 'heading') return <h3 key={f.key} className="pt-2 text-base font-semibold">{f.label}</h3>;
        if (f.type === 'explanation') return <p key={f.key} className="rounded-xl bg-paper/70 p-3 text-sm text-ink-soft">{f.label}</p>;
        const id = `q-${f.key}`;
        const required = f.required && !(f.visual_optional && visualOnly);
        const value = answers[f.key];
        const label = (
          <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
            {f.label}{required ? ' *' : ''}
            {f.required && f.visual_optional && visualOnly && <span className="ml-1 font-normal text-ink-faint">(optional for a mood-board brief)</span>}
            {reviewKeys.includes(f.key) && <span className="ml-2 rounded-full bg-warn-50 px-2 py-0.5 text-xs font-medium text-warn-700">Please check — copied from the earlier request</span>}
          </label>
        );
        const help = f.help_text ? <p className="mt-1 text-xs text-ink-faint">{f.help_text}</p> : null;
        let input: React.ReactNode;
        switch (f.type) {
          case 'long_text':
            input = <textarea id={id} rows={3} maxLength={10000} value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value)} className={inputStyles} disabled={preview} />; break;
          case 'number':
            input = <input id={id} type="number" inputMode="decimal" value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value)} className={inputStyles} disabled={preview} />; break;
          case 'date':
            input = <input id={id} type="date" value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value)} className={inputStyles} disabled={preview} />; break;
          case 'url':
            input = <input id={id} type="url" placeholder="https://" maxLength={2000} value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value)} className={inputStyles} disabled={preview} />; break;
          case 'colour':
            input = (
              <div className="flex items-center gap-2">
                <input id={id} type="color" value={String(value ?? '#c6012b')} onChange={(e) => set(f.key, e.target.value)} className="h-10 w-14 rounded-lg border border-line" disabled={preview} />
                <span className="font-mono text-sm text-ink-soft">{value ? String(value).toUpperCase() : 'Not chosen'}</span>
                {Boolean(value) && !preview && <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => set(f.key, null)}>Clear</button>}
              </div>
            ); break;
          case 'dropdown':
            input = (
              <select id={id} value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value || null)} className={inputStyles} disabled={preview}>
                <option value="">Choose…</option>
                {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            ); break;
          case 'multiple_choice': {
            const chosen = Array.isArray(value) ? (value as string[]) : [];
            input = (
              <div id={id} role="group" aria-label={f.label} className="flex flex-wrap gap-2">
                {f.options.map((o) => (
                  <label key={o} className={cn('flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm', chosen.includes(o) ? 'border-cherry-500 bg-cherry-50' : 'border-line')}>
                    <input type="checkbox" checked={chosen.includes(o)} disabled={preview} onChange={(e) => set(f.key, e.target.checked ? [...chosen, o] : chosen.filter((x) => x !== o))} />{o}
                  </label>
                ))}
              </div>
            ); break;
          }
          case 'checkbox':
            return (
              <div key={f.key}>
                <label className="flex items-start gap-2 text-sm"><input id={id} type="checkbox" checked={value === true} disabled={preview} onChange={(e) => set(f.key, e.target.checked)} className="mt-1" />
                  <span>{f.label}{required ? ' *' : ''}</span></label>{help}
              </div>
            );
          case 'file_upload': {
            const ids = Array.isArray(value) ? (value as string[]) : [];
            input = (
              <div className="space-y-2">
                {ids.length > 0 && <ul className="text-sm">{ids.map((fid) => (
                  <li key={fid} className="flex items-center justify-between gap-2"><span className="truncate">{names[fid] ?? 'Uploaded file'}</span>
                    <button type="button" className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')} onClick={() => set(f.key, ids.filter((x) => x !== fid))}>Remove</button></li>))}</ul>}
                {preview ? <p className="text-xs text-ink-faint">Clients upload a file here.</p> : (
                  <FileUploader jobRequestId={requestId} category="request_attachment" maxMb={maxMb} label="Upload a file" testId={`uploader-q-${f.key}`}
                    onUploaded={(fid, file) => { setNames((n) => ({ ...n, [fid]: file.name })); setAnswers((a) => ({ ...a, [f.key]: [...(Array.isArray(a[f.key]) ? (a[f.key] as string[]) : []), fid] })); }} />
                )}
              </div>
            ); break;
          }
          default:
            input = <input id={id} type="text" maxLength={500} value={String(value ?? '')} onChange={(e) => set(f.key, e.target.value)} className={inputStyles} disabled={preview} />;
        }
        return <div key={f.key}>{label}{input}{help}</div>;
      })}
      {!preview && (
        <>
          <FormMessage state={state} />
          <div className="flex flex-wrap gap-3 border-t border-line pt-6">
            <button type="button" disabled={pending} className={buttonStyles.primary} onClick={() => submit('brief')}>Save and continue</button>
            <button type="button" disabled={pending} className={buttonStyles.secondary} onClick={() => submit('')}>Save draft</button>
            <button type="button" disabled={pending} className={buttonStyles.ghost} onClick={() => submit('details')}>← Back</button>
          </div>
        </>
      )}
    </div>
  );
}

export function TemplateChooser({ requestId, options, current }: { requestId: string; options: Array<{ id: string; name: string; description: string | null }>; current: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <fieldset className="space-y-2" data-testid="template-chooser">
      <legend className="mb-2 text-sm font-medium">Which kind of job is this?</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <label key={o.id} className={cn('cursor-pointer rounded-2xl border p-3 text-sm', current === o.id ? 'border-cherry-500 bg-cherry-50' : 'border-line hover:border-cherry-200')}>
            <input type="radio" name="template" className="sr-only" checked={current === o.id} disabled={pending}
              onChange={() => start(async () => { const r = await chooseTemplateAction(requestId, o.id); setError(r?.ok ? null : r?.message ?? null); router.refresh(); })} />
            <span className="block font-medium">{o.name}</span>
            {o.description && <span className="mt-0.5 block text-xs text-ink-soft">{o.description}</span>}
          </label>
        ))}
      </div>
      <p className="text-xs text-ink-faint">Switching keeps any answers you have already typed.</p>
      {error && <p className="text-sm text-cherry-700">{error}</p>}
    </fieldset>
  );
}
