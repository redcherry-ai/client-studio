'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { fieldErrors, uuid } from '@/lib/validation';
import { requestError } from './errors';

/*
 * Client job-request actions. Each one re-checks the signed-in user and writes
 * AS THAT USER: RLS limits drafts to the requester / organisation managers, and
 * status changes happen only inside database functions.
 */

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);
const detailsSchema = z.object({
  title: z.string().trim().min(2, 'Please give the project a name').max(200),
  category_id: z.union([uuid, z.literal('')]).transform((v) => v || null),
  deliverables: opt(10000),
  intended_use: opt(2000),
  preferred_deadline: z.union([z.iso.date(), z.literal('')]).transform((v) => v || null),
  additional_notes: opt(5000),
});

function read(formData: FormData, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? '')]));
}
const DETAIL_KEYS = ['title', 'category_id', 'deliverables', 'intended_use', 'preferred_deadline', 'additional_notes'];

export async function createRequestAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const values = read(formData, [...DETAIL_KEYS, 'organisation_id']);
  const parsed = detailsSchema.safeParse(values);
  if (!parsed.success) return { message: 'Please check the highlighted fields.', fieldErrors: fieldErrors(parsed.error.issues), values };
  const orgs = user.memberships.filter((m) => m.role === 'client_manager').map((m) => m.organisation.id);
  const organisationId = orgs.includes(values.organisation_id) ? values.organisation_id : orgs[0];
  if (!organisationId) return { message: 'Only Client Managers can submit job requests. Please ask your manager.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('job_requests')
    .insert({ ...parsed.data, organisation_id: organisationId, idempotency_key: randomUUID() }).select('id').single();
  if (error || !data) return { message: 'Your draft could not be saved. Please try again.', values };
  redirect(`/requests/${data.id}/edit?step=questions`);
}

export async function saveDetailsAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const values = read(formData, DETAIL_KEYS);
  const parsed = detailsSchema.safeParse(values);
  if (!parsed.success) return { message: 'Please check the highlighted fields.', fieldErrors: fieldErrors(parsed.error.issues), values };
  const supabase = await createClient();
  const { data } = await supabase.from('job_requests').update(parsed.data).eq('id', requestId).eq('status', 'draft').select('id');
  if (!data?.length) return { message: 'This draft can no longer be edited.' };
  revalidatePath(`/requests/${requestId}`, 'layout');
  const next = String(formData.get('next') ?? '');
  if (next === 'questions' || next === 'brief' || next === 'review') redirect(`/requests/${requestId}/edit?step=${next}`);
  return { ok: true, message: 'Draft saved.' };
}

const briefSchema = z.object({
  briefing_method: z.enum(['written', 'moodboard', 'both']),
  description: opt(20000),
  preferred_colours: opt(500),
  avoid_colours: opt(500),
  style_keywords: opt(500),
  typography_aesthetic: opt(1000),
  desired_feeling: opt(1000),
  dislikes: opt(2000),
});
const BRIEF_KEYS = ['briefing_method', 'description', 'preferred_colours', 'avoid_colours', 'style_keywords', 'typography_aesthetic', 'desired_feeling', 'dislikes'];

/** Saves the brief. Switching method never deletes what was already entered. */
export async function saveBriefAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const values = read(formData, BRIEF_KEYS);
  const parsed = briefSchema.safeParse(values);
  if (!parsed.success) return { message: 'Please check the highlighted fields.', fieldErrors: fieldErrors(parsed.error.issues), values };
  const supabase = await createClient();
  const { data } = await supabase.from('job_requests').update(parsed.data).eq('id', requestId).eq('status', 'draft').select('id');
  if (!data?.length) return { message: 'This draft can no longer be edited.' };
  revalidatePath(`/requests/${requestId}`, 'layout');
  const next = String(formData.get('next') ?? '');
  if (next === 'files' || next === 'details' || next === 'questions') redirect(`/requests/${requestId}/edit?step=${next}`);
  return { ok: true, message: 'Draft saved.' };
}

/** Saved as soon as the client picks a method, so a reload never loses the choice. */
export async function saveBriefingMethodAction(requestId: string, method: string): Promise<{ ok: boolean }> {
  await requireUser();
  const parsed = z.enum(['written', 'moodboard', 'both']).safeParse(method);
  if (!parsed.success) return { ok: false };
  const supabase = await createClient();
  const { data } = await supabase.from('job_requests').update({ briefing_method: parsed.data }).eq('id', requestId).eq('status', 'draft').select('id');
  return { ok: !!data?.length };
}

export async function submitRequestAction(requestId: string): Promise<ActionState & { step?: string }> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_job_request', { p_job_request_id: requestId });
  if (error) {
    const e = requestError(error.message);
    return { message: e.message, step: e.step };
  }
  kickOutbox();
  redirect(`/requests/${requestId}?submitted=1`);
}

export async function replyToRequestAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const message = String(formData.get('message') ?? '').trim();
  if (message.length < 2) return { message: 'Please write a message.' };
  if (message.length > 10000) return { message: 'Please keep your message under 10,000 characters.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_job_request_reply', { p_job_request_id: requestId, p_message: message });
  if (error) return { message: requestError(error.message).message };
  kickOutbox();
  revalidatePath(`/requests/${requestId}`);
  redirect(`/requests/${requestId}?replied=1`);
}
