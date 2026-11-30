'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { createClient } from '@/lib/supabase/server';
import { serverEnv } from '@/lib/env';
import { getAssurance, needsMfaStepUp } from '@/lib/auth/mfa';
import { email, safeNextPath } from '@/lib/validation';

const GENERIC_FAILURE = 'That email and password did not match an active account.';

export async function signInAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z.object({ email, password: z.string().min(1).max(128) }).safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { message: GENERIC_FAILURE };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { message: GENERIC_FAILURE };

  const { data: profile } = await supabase.from('profiles').select('status').eq('id', data.user.id).maybeSingle();
  if (profile?.status !== 'active') {
    await supabase.auth.signOut();
    return { message: GENERIC_FAILURE };
  }

  const next = safeNextPath(formData.get('next'), '/');
  if (needsMfaStepUp(await getAssurance(supabase))) {
    redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

export async function verifyMfaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const code = String(formData.get('code') ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return { message: 'Enter the 6-digit code from your authenticator app.' };
  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp?.[0];
  if (!factor) redirect('/');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { message: 'That code was not accepted. Codes refresh every 30 seconds — please try again.' };
  redirect(safeNextPath(formData.get('next'), '/'));
}

export async function requestPasswordResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = email.safeParse(formData.get('email'));
  const done: ActionState = {
    ok: true,
    message: 'If an account exists for that address, a password reset link is on its way. It expires in one hour.',
  };
  if (!parsed.success) return { message: 'Enter a valid email address.' };
  const supabase = await createClient();
  // Same response whether or not the account exists (no account enumeration).
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${serverEnv().APP_URL}/auth/confirm?next=/account/update-password`,
  });
  return done;
}
