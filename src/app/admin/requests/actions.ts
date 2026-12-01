'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';
import { requestError } from '@/app/requests/errors';

/* Administrator request processing. Each action re-checks admin status; the
   database functions re-check again and do the work in one transaction. */

const acceptSchema = z.object({
  title: z.string().trim().min(2).max(200),
  category_id: z.union([uuid, z.literal('')]).transform((v) => v || undefined),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  agreed_completion_date: z.union([z.iso.date(), z.literal('')]).transform((v) => v || undefined),
});

export async function acceptRequestAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = acceptSchema.safeParse(Object.fromEntries(['title', 'category_id', 'priority', 'agreed_completion_date'].map((k) => [k, String(formData.get(k) ?? '')])));
  if (!parsed.success) return { message: 'Please give the project a title (2–200 characters).' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('accept_job_request', {
    p_job_request_id: requestId, p_title: parsed.data.title, p_category_id: parsed.data.category_id,
    p_priority: parsed.data.priority, p_agreed_completion_date: parsed.data.agreed_completion_date,
  });
  if (error) return { message: requestError(error.message).message };
  kickOutbox();
  redirect(`/admin/projects/${data}?accepted=1`);
}

export async function requestInfoAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const message = String(formData.get('message') ?? '').trim();
  if (message.length < 5) return { message: 'Please write your question for the client.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('request_more_information', { p_job_request_id: requestId, p_message: message.slice(0, 10000) });
  if (error) return { message: requestError(error.message).message };
  kickOutbox();
  revalidatePath(`/admin/requests/${requestId}`);
  return { ok: true, message: 'Question sent. The request is now Awaiting Information.' };
}

export async function declineRequestAction(requestId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const note = String(formData.get('note') ?? '').trim().slice(0, 2000);
  const supabase = await createClient();
  const { error } = await supabase.rpc('decline_job_request', { p_job_request_id: requestId, p_note: note || undefined });
  if (error) return { message: requestError(error.message).message };
  kickOutbox();
  revalidatePath(`/admin/requests/${requestId}`);
  return { ok: true, message: 'Request declined. The client has been told.' };
}

export async function markUnderReviewAction(requestId: string) {
  await requireAdmin();
  const supabase = await createClient();
  await supabase.rpc('mark_job_request_under_review', { p_job_request_id: requestId });
  revalidatePath(`/admin/requests/${requestId}`);
}
