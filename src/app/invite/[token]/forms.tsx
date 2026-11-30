'use client';

import { useActionState } from 'react';
import { FormMessage, SubmitButton } from '@/components/form';
import { Field } from '@/components/ui';
import { acceptAsExistingUserAction, createAccountAndAcceptAction } from './actions';

export function NewAccountForm({ token, email }: { token: string; email: string }) {
  const [state, action] = useActionState(createAccountAndAcceptAction.bind(null, token), null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Email" name="email" value={email} readOnly disabled hint="Your invitation is for this address." />
      <Field label="Your full name" name="fullName" autoComplete="name" required defaultValue={state?.values?.fullName} error={state?.fieldErrors?.fullName} />
      <Field label="Create a password" name="password" type="password" autoComplete="new-password" required
        hint="At least 12 characters, including letters and numbers." error={state?.fieldErrors?.password} />
      <Field label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" required error={state?.fieldErrors?.confirmPassword} />
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Setting up your account…">Accept invitation</SubmitButton>
    </form>
  );
}

export function AcceptExistingForm({ token }: { token: string }) {
  const [state, action] = useActionState(acceptAsExistingUserAction.bind(null, token), null);
  return (
    <form action={action} className="space-y-4">
      <FormMessage state={state} />
      <SubmitButton className="w-full" pendingLabel="Accepting…">Accept invitation</SubmitButton>
    </form>
  );
}
