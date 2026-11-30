'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { dispatchOutbox } from '@/lib/notifications/dispatcher';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { inviteInput, orgRole, organisationInput, uuid } from '@/lib/validation';

/*
 * Every action:
 *   1. re-verifies the caller is an active Red Cherry administrator
 *      (never trusts that the page was only reachable by admins);
 *   2. writes AS THE ADMIN USER so Row Level Security and the database guard
 *      triggers apply. The privileged client is used only for the Auth admin
 *      API (ban / unban), which has no RLS equivalent.
 */

const fail = (message: string): ActionState => ({ ok: false, message });

/** Send queued emails straight away (the scheduled worker is the safety net). */
function kickOutbox() {
  after(async () => {
    try {
      // Drain in bounded batches so a backlog cannot delay a new email.
      for (let i = 0; i < 5; i++) {
        const { claimed } = await dispatchOutbox(25);
        if (claimed < 25) break;
      }
    } catch (e) {
      console.error('[outbox] immediate dispatch failed; scheduled worker will retry', e);
    }
  });
}

export async function createOrganisationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = organisationInput.safeParse({ name: formData.get('name'), slug: formData.get('slug') });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase.from('organisations').insert(parsed.data).select('id').single();
  if (error) return fail(error.code === '23505' ? 'That short name is already in use.' : 'The organisation could not be created.');
  redirect(`/admin/organisations/${data.id}`);
}

export async function updateOrganisationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = uuid.parse(formData.get('organisationId'));
  const parsed = organisationInput.extend({ status: z.enum(['active', 'archived']) }).safeParse({
    name: formData.get('name'), slug: formData.get('slug'), status: formData.get('status'),
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await createClient();
  const { error } = await supabase.from('organisations').update(parsed.data).eq('id', id);
  if (error) return fail(error.code === '23505' ? 'That short name is already in use.' : 'Changes could not be saved.');
  revalidatePath(`/admin/organisations/${id}`);
  return { ok: true, message: 'Organisation updated.' };
}

export async function inviteUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = inviteInput.safeParse({
    organisationId: formData.get('organisationId'), email: formData.get('email'), role: formData.get('role'),
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await createClient();

  const { data: existing } = await supabase.from('organisation_memberships')
    .select('id, status, profile:profiles!organisation_memberships_user_id_fkey!inner(email)')
    .eq('organisation_id', parsed.data.organisationId)
    .eq('profile.email', parsed.data.email)
    .maybeSingle();
  if (existing?.status === 'active') return fail('That person is already an active member of this organisation.');

  const { error } = await supabase.from('invitations').insert({
    organisation_id: parsed.data.organisationId, email: parsed.data.email, role: parsed.data.role,
  });
  if (error) {
    return fail(error.code === '23505'
      ? 'There is already an open invitation for that email. Use “Resend” instead.'
      : 'The invitation could not be created.');
  }
  kickOutbox();
  revalidatePath(`/admin/organisations/${parsed.data.organisationId}`);
  return { ok: true, message: `Invitation sent to ${parsed.data.email}.` };
}

export async function resendInvitationAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('invitationId'));
  const supabase = await createClient();
  await supabase.rpc('resend_invitation', { p_invitation_id: id }).throwOnError();
  kickOutbox();
  revalidatePath('/admin/organisations', 'layout');
}

export async function revokeInvitationAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('invitationId'));
  const supabase = await createClient();
  await supabase.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', id).throwOnError();
  revalidatePath('/admin/organisations', 'layout');
}

export async function changeRoleAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('membershipId'));
  const role = orgRole.parse(formData.get('role'));
  const supabase = await createClient();
  await supabase.from('organisation_memberships').update({ role }).eq('id', id).throwOnError();
  revalidatePath('/admin/organisations', 'layout');
}

export async function setMembershipStatusAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('membershipId'));
  const status = z.enum(['active', 'deactivated']).parse(formData.get('status'));
  const supabase = await createClient();
  // Deactivation also revokes approval authority (database trigger).
  await supabase.from('organisation_memberships').update({ status }).eq('id', id).throwOnError();
  revalidatePath('/admin/organisations', 'layout');
}

/**
 * Deactivate / reactivate a person's whole account. The profile status cuts
 * off all data access immediately (RLS), and the Auth ban stops new sign-ins
 * and session refreshes.
 */
export async function setAccountStatusAction(formData: FormData) {
  const admin = await requireAdmin();
  const userId = uuid.parse(formData.get('userId'));
  const status = z.enum(['active', 'deactivated']).parse(formData.get('status'));
  if (userId === admin.id) throw new Error('You cannot deactivate your own account.');
  const supabase = await createClient();
  await supabase.from('profiles').update({ status }).eq('id', userId).throwOnError();
  const { error } = await createAdminClient().auth.admin.updateUserById(userId, {
    ban_duration: status === 'deactivated' ? '876000h' : 'none',
  });
  if (error) console.error('[admin] auth ban update failed', error.message);
  revalidatePath('/admin/organisations', 'layout');
}

export async function grantApproverAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z.object({
    organisationId: uuid,
    userId: uuid,
    projectId: z.union([uuid, z.literal('')]),
  }).safeParse({ organisationId: formData.get('organisationId'), userId: formData.get('userId'), projectId: formData.get('projectId') ?? '' });
  if (!parsed.success) return fail('Choose a member and a scope.');
  const supabase = await createClient();
  const { error } = await supabase.from('artwork_approval_permissions').insert({
    organisation_id: parsed.data.organisationId,
    user_id: parsed.data.userId,
    project_id: parsed.data.projectId || null,
  });
  if (error) {
    return fail(error.code === '23505' ? 'That person already holds this approval authority.'
      : 'Approval authority could not be granted. The person must be an active member.');
  }
  revalidatePath(`/admin/organisations/${parsed.data.organisationId}`);
  return { ok: true, message: 'Approval authority granted.' };
}

export async function revokeApproverAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('permissionId'));
  const reason = z.string().trim().max(500).parse(formData.get('reason') ?? '') || 'Revoked by administrator';
  const supabase = await createClient();
  await supabase.from('artwork_approval_permissions')
    .update({ revoked_at: new Date().toISOString(), revoke_reason: reason }).eq('id', id).throwOnError();
  revalidatePath('/admin/organisations', 'layout');
}

export async function retryNotificationAction(formData: FormData) {
  await requireAdmin();
  const id = uuid.parse(formData.get('notificationId'));
  const supabase = await createClient();
  await supabase.rpc('retry_notification', { p_id: id }).throwOnError();
  kickOutbox();
  revalidatePath('/admin/notifications');
}

export async function dispatchNowAction() {
  await requireAdmin();
  await dispatchOutbox(50);
  revalidatePath('/admin/notifications');
}
