'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { feedbackError } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const feedbackSchema = z.object({
  kind: z.enum(['comment', 'change_request']),
  body: z.string().max(20000),
  items: z.array(z.object({
    page_id: uuid.optional(),
    page_url: z.string().max(2000).optional(),
    general: z.boolean().optional(),
    description: z.string().trim().min(1, 'Describe the change for every page item.').max(10000),
  })).max(50),
  files: z.array(z.object({ file_id: uuid, kind: z.enum(['annotated_pdf', 'supporting']), item_index: z.number().int().min(1).max(50).optional() })).max(30),
  idempotencyKey: uuid,
});
export type FeedbackInput = z.input<typeof feedbackSchema>;

const refresh = (projectId: string, pkgId: string) => {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
};

/** Client feedback on the exact version shown. Idempotent: the key is fixed until the submission succeeds. */
export async function submitFeedbackAction(projectId: string, pkgId: string, versionId: string, input: FeedbackInput): Promise<ActionState> {
  const user = await requireUser();
  if (user.isAdmin) return { message: 'Feedback is given by the client. Use internal notes for Red Cherry comments.' };
  if (![projectId, pkgId, versionId].every((v) => uuid.safeParse(v).success)) return { message: 'Invalid request.' };
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success) return { message: parsed.error.issues[0].message.startsWith('Describe') ? parsed.error.issues[0].message : 'Please check your feedback and try again.' };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_artwork_feedback', {
    p_version_id: versionId, p_kind: v.kind, p_body: v.body, p_items: v.items, p_files: v.files, p_idempotency_key: v.idempotencyKey,
  });
  if (error) return { message: feedbackError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  return { ok: true, message: v.kind === 'change_request' ? 'Thanks — your change request has been sent to Red Cherry.' : 'Thanks — your comment has been sent to Red Cherry.' };
}

export async function addAmendmentAction(projectId: string, pkgId: string, feedbackId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  if (![projectId, pkgId, feedbackId].every((v) => uuid.safeParse(v).success)) return { message: 'Invalid request.' };
  const body = String(formData.get('body') ?? '').trim();
  if (!body) return { message: 'Write your addition.' };
  if (body.length > 20000) return { message: 'Please keep it under 20,000 characters.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_feedback_amendment', { p_feedback_id: feedbackId, p_body: body });
  if (error) return { message: feedbackError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  return { ok: true, message: 'Added. Red Cherry has been told.' };
}

/** Reveals the staging login to an authorised project member. Each reveal is audited in the database. */
export async function revealStagingAction(pkgId: string): Promise<{ username?: string; password?: string; message?: string }> {
  await requireUser();
  if (!uuid.safeParse(pkgId).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('reveal_staging_credentials', { p_package_id: pkgId });
  const row = (data as Array<{ username: string; password: string }> | null)?.[0];
  if (error || !row) return { message: 'The staging login is not available.' };
  return { username: row.username, password: row.password };
}
