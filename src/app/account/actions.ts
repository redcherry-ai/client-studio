'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { fieldErrors, password } from '@/lib/validation';

export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = z.object({ fullName: z.string().trim().min(2).max(200), phone: z.string().trim().max(50) })
    .safeParse({ fullName: formData.get('fullName'), phone: formData.get('phone') ?? '' });
  if (!parsed.success) return { message: 'Please enter your name (2–200 characters).' };
  const supabase = await createClient();
  const { error } = await supabase.from('profiles')
    .update({ full_name: parsed.data.fullName, phone: parsed.data.phone || null }).eq('id', user.id);
  if (error) return { message: 'Your details could not be saved. Please try again.' };
  revalidatePath('/account');
  return { ok: true, message: 'Your details have been saved.' };
}

export async function updatePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/login');
  const parsed = z.object({ password, confirm: z.string() })
    .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
    .safeParse({ password: formData.get('password'), confirm: formData.get('confirm') });
  if (!parsed.success) {
    return { message: 'Please fix the highlighted fields.', fieldErrors: fieldErrors(parsed.error.issues) };
  }
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return { message: error.code === 'reauthentication_needed'
      ? 'For your security, please sign in again before changing your password.'
      : error.code === 'same_password' ? 'Choose a password you have not used here before.'
      : 'Your password could not be updated. Please try again.' };
  }
  await supabase.auth.signOut({ scope: 'others' });
  return { ok: true, message: 'Your password has been updated. Other sessions have been signed out.' };
}

export type EnrolState = (ActionState & { factorId?: string; qr?: string; secret?: string }) | null;

export async function startMfaEnrolmentAction(): Promise<EnrolState> {
  await requireUser();
  const supabase = await createClient();
  // Remove abandoned, unverified factors before starting again.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
  if (error || !data) return { message: 'Two-step verification could not be started. Please try again.' };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

export async function verifyMfaEnrolmentAction(prev: EnrolState, formData: FormData): Promise<EnrolState> {
  await requireUser();
  const code = String(formData.get('code') ?? '').replace(/\s/g, '');
  const factorId = String(formData.get('factorId') ?? '');
  if (!/^\d{6}$/.test(code) || !factorId) return { ...prev, ok: false, message: 'Enter the 6-digit code shown in your app.' };
  const supabase = await createClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { ...prev, ok: false, message: 'That code was not accepted. Please try the next code.' };
  revalidatePath('/account');
  return { ok: true, message: 'Two-step verification is now on. You will be asked for a code each time you sign in.' };
}

export async function removeMfaAction(formData: FormData) {
  await requireUser(); // requireUser already insists on aal2 when a factor exists
  const supabase = await createClient();
  const factorId = z.uuid().parse(formData.get('factorId'));
  await supabase.auth.mfa.unenroll({ factorId });
  revalidatePath('/account');
}
