'use client';

import { useActionState, useState } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { cn, inputStyles } from '@/components/ui';
import { saveOrgRemindersAction, saveProofRemindersAction, sendReminderNowAction } from '@/app/admin/projects/[id]/proofs/reminder-actions';

export function ProofRemindersForm({ projectId, pkgId, paused, ownSteps, orgSteps }: { projectId: string; pkgId: string; paused: boolean; ownSteps: number[] | null; orgSteps: number[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveProofRemindersAction.bind(null, projectId, pkgId), null);
  const [mode, setMode] = useState(ownSteps ? 'custom' : 'default');
  return (
    <form action={action} className="space-y-2" data-testid="proof-reminders-form">
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="schedule" value="default" checked={mode === 'default'} onChange={() => setMode('default')} />Client&rsquo;s usual schedule ({orgSteps.join(', ')} days)</label>
      <label className="flex items-center gap-2 text-sm"><input type="radio" name="schedule" value="custom" checked={mode === 'custom'} onChange={() => setMode('custom')} />Different for this proof</label>
      {mode === 'custom' && (
        <input aria-label="Days after the review date" name="steps" defaultValue={(ownSteps ?? orgSteps).join(', ')} placeholder="0, 3, 7" className={cn(inputStyles, 'text-sm')} />
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="paused" defaultChecked={paused} />Pause reminders for this proof</label>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save reminder settings</SubmitButton>
    </form>
  );
}

export function SendReminderButton({ projectId, pkgId }: { projectId: string; pkgId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(sendReminderNowAction.bind(null, projectId, pkgId), null);
  return (
    <form action={action} className="space-y-2">
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Sending…">Send a reminder now</SubmitButton>
    </form>
  );
}

export function OrgRemindersForm({ orgId, enabled, steps }: { orgId: string; enabled: boolean; steps: number[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveOrgRemindersAction.bind(null, orgId), null);
  return (
    <form action={action} className="space-y-2" data-testid="org-reminders-form">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={enabled} />Send review reminders to this client</label>
      <label htmlFor="org-steps" className="block text-sm font-medium">Days after the review date</label>
      <input id="org-steps" name="steps" defaultValue={steps.join(', ')} placeholder="0, 3, 7" className={cn(inputStyles, 'text-sm')} />
      <p className="text-xs text-ink-faint">Up to three. 0 means on the review date itself.</p>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Saving…">Save reminder defaults</SubmitButton>
    </form>
  );
}
