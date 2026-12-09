'use client';

import { useActionState, useState } from 'react';
import { submitKeepingValues } from '@/components/checklist';
import { FormMessage, type ActionState } from '@/components/form';
import { buttonStyles, cn, inputStyles } from '@/components/ui';
import { submitConceptAction } from './concept-actions';

type C = { id: string; label: string; title: string };

export function ConceptResponseForm({ projectId, pkgId, concepts, idempotencyKey, settings, canFinal, notice }: {
  projectId: string; pkgId: string; concepts: C[]; idempotencyKey: string; canFinal: boolean; notice: string;
  settings: { multiple: boolean; ranking: boolean; changes: boolean; none: boolean };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(submitConceptAction.bind(null, projectId, pkgId, concepts.map((c) => c.id), idempotencyKey), null);
  const [kind, setKind] = useState<'preference' | 'final'>('preference');
  const [none, setNone] = useState(false);
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-4" data-testid="concept-form">
      <p className="rounded-xl bg-paper/70 p-3 text-sm font-medium">{notice}</p>
      {canFinal && (
        <fieldset className="space-y-1 text-sm">
          <legend className="mb-1 font-semibold">What are you sending?</legend>
          <label className="flex items-center gap-2"><input type="radio" name="kind" value="preference" checked={kind === 'preference'} onChange={() => setKind('preference')} />My preference (Red Cherry will wait for the final selection)</label>
          <label className="flex items-center gap-2"><input type="radio" name="kind" value="final" checked={kind === 'final'} onChange={() => setKind('final')} />The final selection for our organisation</label>
        </fieldset>
      )}
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-semibold">{settings.multiple ? 'Which concepts do you prefer?' : 'Which concept do you prefer?'}</legend>
        {concepts.map((c) => (
          <div key={c.id} className="rounded-xl border border-line p-3" data-testid="concept-choice">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
                {settings.multiple
                  ? <input type="checkbox" name={`pref_${c.id}`} disabled={none} />
                  : <input type="radio" name="pref" value={c.id} disabled={none} />}
                Concept {c.label} — {c.title}
              </label>
              {settings.ranking && (
                <label className="flex items-center gap-1.5 text-xs text-ink-soft">Rank
                  <select name={`rank_${c.id}`} defaultValue="" aria-label={`Rank for Concept ${c.label}`} className="rounded-lg border border-line bg-surface px-2 py-1">
                    <option value="">—</option>
                    {concepts.map((_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
                  </select>
                </label>
              )}
            </div>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-ink-soft">Comments on Concept {c.label} (optional)</summary>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <textarea name={`likes_${c.id}`} rows={2} maxLength={2000} aria-label={`What you like about Concept ${c.label}`} placeholder="What do you like?" className={inputStyles} />
                <textarea name={`dislikes_${c.id}`} rows={2} maxLength={2000} aria-label={`What you dislike about Concept ${c.label}`} placeholder="What don’t you like?" className={inputStyles} />
                {settings.changes && <textarea name={`changes_${c.id}`} rows={2} maxLength={2000} aria-label={`Changes to Concept ${c.label}`} placeholder="What would you change?" className={cn(inputStyles, 'sm:col-span-2')} />}
              </div>
            </details>
          </div>
        ))}
      </fieldset>
      {settings.none && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="none" checked={none} onChange={(e) => setNone(e.target.checked)} />None of these concepts are suitable</label>
      )}
      <div>
        <label htmlFor="concept-reason" className="mb-1.5 block text-sm font-medium">{none ? 'What is missing?' : 'Why do you prefer it?'} <span className="font-normal text-ink-faint">(optional)</span></label>
        <textarea id="concept-reason" name="reason" rows={3} maxLength={4000} className={inputStyles} />
      </div>
      {!none && concepts.length > 1 && (
        <div>
          <label htmlFor="concept-combination" className="mb-1.5 block text-sm font-medium">Combine elements from different concepts <span className="font-normal text-ink-faint">(optional)</span></label>
          <textarea id="concept-combination" name="combination" rows={2} maxLength={4000} placeholder="e.g. Concept A’s layout with Concept B’s colour palette" className={inputStyles} />
        </div>
      )}
      <FormMessage state={state} />
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonStyles.primary}>
        {pending ? 'Sending…' : kind === 'final' ? 'Confirm our selected direction' : 'Send my preference'}
      </button>
    </form>
  );
}
