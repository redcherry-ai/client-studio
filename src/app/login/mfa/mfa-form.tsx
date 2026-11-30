'use client';

import { useActionState } from 'react';
import { FormMessage, SubmitButton } from '@/components/form';
import { Field } from '@/components/ui';
import { verifyMfaAction } from '../actions';

export function MfaForm({ next }: { next?: string }) {
  const [state, action] = useActionState(verifyMfaAction, null);
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="next" value={next ?? ''} />
      <Field label="Authentication code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Verifying…">Verify</SubmitButton>
    </form>
  );
}
