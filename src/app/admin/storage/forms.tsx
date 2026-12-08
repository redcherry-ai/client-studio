'use client';

import { useActionState } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { inputStyles } from '@/components/ui';
import { setAllowanceAction } from './actions';

export function AllowanceForm({ gb }: { gb: number }) {
  const [state, action] = useActionState<ActionState, FormData>(setAllowanceAction, null);
  return (
    <form action={action} className="space-y-2">
      <label htmlFor="allowance-gb" className="block text-sm font-medium">Allowance (GB)</label>
      <input id="allowance-gb" name="gb" type="number" min={1} max={100000} step="any" defaultValue={gb} className={inputStyles} />
      <p className="text-xs text-ink-faint">Match this to your Supabase plan&rsquo;s storage (Pro includes 100 GB). Changing it doesn&rsquo;t change the plan.</p>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save allowance</SubmitButton>
    </form>
  );
}
