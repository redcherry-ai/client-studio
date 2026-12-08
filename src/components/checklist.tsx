'use client';

import { startTransition, useState, type FormEvent } from 'react';
import { cn, inputStyles } from '@/components/ui';
import { CHECKLIST_DISCLAIMER, type ChecklistItem, type ChecklistResponse } from '@/lib/checklists';

/**
 * Submits a form to a server action without React's automatic form reset, so a
 * refused approval keeps what the approver ticked (the ticks are React state).
 */
export function submitKeepingValues(action: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
}

/** The checklist an approver works through. Nothing is pre-ticked; the database re-checks every answer. */
export function ChecklistFields({ name, items, onComplete }: { name: string; items: ChecklistItem[]; onComplete?: (complete: boolean) => void }) {
  const [answers, setAnswers] = useState<Record<string, '' | 'checked' | 'na'>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const set = (key: string, v: '' | 'checked' | 'na', r = reasons) => {
    const next = { ...answers, [key]: v };
    setAnswers(next);
    onComplete?.(items.every((i) => !i.required ? true : next[i.key] === 'checked' || (next[i.key] === 'na' && (!i.na_reason_required || (r[i.key] ?? '').trim()))));
  };
  const done = items.filter((i) => answers[i.key]).length;
  return (
    <fieldset className="space-y-2 rounded-xl border border-line p-3" data-testid="approval-checklist">
      <legend className="px-1 text-sm font-semibold">{name} <span className="font-normal text-ink-faint">· {done} of {items.length}</span></legend>
      <ul className="space-y-2">
        {items.map((i) => {
          const v = answers[i.key] ?? '';
          return (
            <li key={i.key} className="text-sm" data-testid="checklist-item">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
                <label className="flex min-w-0 flex-1 items-start gap-2">
                  <input type="checkbox" name={`cl_${i.key}`} value="checked" checked={v === 'checked'} onChange={(e) => set(i.key, e.target.checked ? 'checked' : '')} className="mt-1" />
                  <span>{i.label}{i.required ? '' : <span className="text-ink-faint"> (optional)</span>}
                    {i.notes && <span className="block text-xs text-ink-faint">{i.notes}</span>}</span>
                </label>
                {i.allow_na && (
                  <label className="flex items-center gap-1.5 text-xs text-ink-soft">
                    <input type="checkbox" name={`cl_${i.key}`} value="na" checked={v === 'na'} onChange={(e) => set(i.key, e.target.checked ? 'na' : '')} aria-label={`${i.label}: not applicable`} />
                    Not applicable
                  </label>
                )}
              </div>
              {v === 'na' && (
                <input name={`cl_${i.key}_reason`} maxLength={500} aria-label={`Why “${i.label}” is not applicable`} aria-required={i.na_reason_required}
                  placeholder={i.na_reason_required ? 'Why is this not applicable? (required)' : 'Why is this not applicable? (optional)'}
                  value={reasons[i.key] ?? ''} onChange={(e) => { const r = { ...reasons, [i.key]: e.target.value }; setReasons(r); set(i.key, 'na', r); }}
                  className={cn(inputStyles, 'mt-1.5 ml-6 w-[calc(100%-1.5rem)] py-1.5 text-sm')} />
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-faint">{CHECKLIST_DISCLAIMER}</p>
    </fieldset>
  );
}

/** The answers recorded with an approval. */
export function ChecklistAnswers({ name, version, responses }: { name: string; version: number; responses: ChecklistResponse[] }) {
  return (
    <details className="mt-1 text-xs text-ink-soft" data-testid="checklist-answers">
      <summary className="cursor-pointer">Checklist: {name} v{version} ({responses.filter((r) => r.response !== 'unchecked').length} of {responses.length} answered)</summary>
      <ul className="mt-1 space-y-0.5">
        {responses.map((r) => (
          <li key={r.key}>
            {r.response === 'checked' ? '✓' : r.response === 'na' ? 'N/A' : '—'} {r.label}
            {r.response === 'na' && r.reason && <span className="text-ink-faint"> — {r.reason}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
