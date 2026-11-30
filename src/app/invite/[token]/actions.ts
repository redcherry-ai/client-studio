'use server';

import { redirect } from 'next/navigation';
import type { ActionState } from '@/components/form';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { looksLikeInvitationToken } from '@/lib/invitations/token';
import { acceptNewAccountInput, fieldErrors } from '@/lib/validation';

const INVALID = 'This invitation is no longer valid. Please ask Red Cherry to send a new one.';

async function lookup(token: string) {
  if (!looksLikeInvitationToken(token)) return null;
  const { data } = await createAdminClient().rpc('get_invitation_by_token', { p_token: token });
  const inv = data?.[0];
  return inv && inv.state === 'open' ? inv : null;
}

/**
 * New invitee: create the account for the INVITED email address (never an
 * address from the form), sign in, then redeem the invitation as that user.
 * Role and organisation come only from the invitation row (accept_invitation).
 */
export async function createAccountAndAcceptAction(token: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const inv = await lookup(token);
  if (!inv) return { message: INVALID };
  if (inv.account_exists) return { message: 'An account already exists for this email address. Please sign in to accept.' };

  const parsed = acceptNewAccountInput.safeParse({
    fullName: formData.get('fullName'),
    password: formData.get('password'),
    confirmPassword: formData.get('confirmPassword'),
  });
  if (!parsed.success) {
    return {
      message: 'Please fix the highlighted fields.',
      fieldErrors: fieldErrors(parsed.error.issues),
      values: { fullName: String(formData.get('fullName') ?? '') },
    };
  }

  const { error: createError } = await createAdminClient().auth.admin.createUser({
    email: inv.email,
    password: parsed.data.password,
    // Possession of the emailed, single-use invitation token proves control of the address.
    email_confirm: true,
    user_metadata: { full_name: parsed.data.fullName },
  });
  if (createError) {
    return { message: createError.code === 'weak_password'
      ? 'Please choose a stronger password (at least 12 characters with letters and numbers).'
      : 'Your account could not be created. Please try again or contact Red Cherry.' };
  }

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: inv.email, password: parsed.data.password });
  if (signInError) return { message: 'Your account was created but we could not sign you in. Please sign in to finish.' };

  const { error } = await supabase.rpc('accept_invitation', { p_token: token });
  if (error) return { message: INVALID };
  redirect('/?welcome=1');
}

/** Existing account: redeem while signed in as the invited address. */
export async function acceptAsExistingUserAction(token: string): Promise<ActionState> {
  if (!looksLikeInvitationToken(token)) return { message: INVALID };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);
  const { error } = await supabase.rpc('accept_invitation', { p_token: token });
  if (error) return { message: INVALID };
  redirect('/?welcome=1');
}
