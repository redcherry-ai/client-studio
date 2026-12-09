'use client';

import { useActionState, useState, useTransition } from 'react';
import { FormMessage, SubmitButton, type ActionState } from '@/components/form';
import { Field, Notice, buttonStyles } from '@/components/ui';
import {
  startMfaEnrolmentAction, updatePasswordAction, updateProfileAction, verifyMfaEnrolmentAction, type EnrolState,
} from './actions';

export function ProfileForm({ fullName, phone }: { fullName: string; phone: string }) {
  const [state, action] = useActionState(updateProfileAction, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="Full name" name="fullName" defaultValue={fullName} autoComplete="name" required />
      <Field label="Phone (optional)" name="phone" defaultValue={phone} autoComplete="tel" />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Saving…">Save details</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useActionState<ActionState, FormData>(updatePasswordAction, null);
  return (
    <form action={action} className="space-y-4">
      <Field label="New password" name="password" type="password" autoComplete="new-password" required
        hint="At least 12 characters, including letters and numbers." error={state?.fieldErrors?.password} />
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required error={state?.fieldErrors?.confirm} />
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Updating…">Update password</SubmitButton>
    </form>
  );
}

export function MfaEnrolment() {
  const [enrol, setEnrol] = useState<EnrolState>(null);
  const [pending, start] = useTransition();
  const [state, verify] = useActionState(verifyMfaEnrolmentAction, null);

  if (state?.ok) return <Notice tone="success">{state.message}</Notice>;
  if (!enrol?.factorId) {
    return (
      <div className="space-y-3">
        {enrol?.message && <Notice tone="error">{enrol.message}</Notice>}
        <button type="button" disabled={pending} className={buttonStyles.secondary}
          onClick={() => start(async () => setEnrol(await startMfaEnrolmentAction()))}>
          {pending ? 'Preparing…' : 'Turn on two-step verification'}
        </button>
      </div>
    );
  }
  return (
    <form action={verify} className="grid grid-cols-1 gap-5 sm:grid-cols-[180px_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={enrol.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-xl border border-line bg-white p-2" />
      <div className="space-y-4">
        <p className="text-sm text-ink-soft">
          Scan the QR code with an authenticator app (for example Microsoft Authenticator, Google Authenticator or 1Password),
          then enter the 6-digit code it shows.
        </p>
        <details className="text-xs text-ink-faint">
          <summary className="cursor-pointer">Can&apos;t scan? Enter this key manually</summary>
          <code className="mt-2 block break-all rounded-lg bg-paper p-2 text-ink">{enrol.secret}</code>
        </details>
        <input type="hidden" name="factorId" value={enrol.factorId} />
        <Field label="Code from your app" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
        <FormMessage state={state} />
        <SubmitButton pendingLabel="Verifying…">Confirm and turn on</SubmitButton>
      </div>
    </form>
  );
}
