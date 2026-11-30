'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { AuthShell } from '@/components/app-header';
import { FormMessage, SubmitButton } from '@/components/form';
import { Field } from '@/components/ui';
import { requestPasswordResetAction } from '../login/actions';

export default function ForgotPasswordPage() {
  const [state, action] = useActionState(requestPasswordResetAction, null);
  return (
    <AuthShell title="Reset your password" subtitle="We will email you a secure link to choose a new password.">
      <form action={action} className="space-y-5">
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <FormMessage state={state} />
        <SubmitButton className="w-full" pendingLabel="Sending…">Send reset link</SubmitButton>
        <p className="text-center text-sm"><Link href="/login" className="text-cherry-700 hover:underline">Back to sign in</Link></p>
      </form>
    </AuthShell>
  );
}
