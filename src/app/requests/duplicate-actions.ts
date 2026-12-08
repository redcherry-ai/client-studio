'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/components/form';
import { requireAdmin, requireUser } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

/** "Request similar work": a NEW DRAFT the client reviews and submits. Nothing is sent to Red Cherry yet. */
export async function duplicateAction(source: { requestId?: string; projectId?: string }, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  const id = source.requestId ?? source.projectId ?? '';
  if (!uuid.safeParse(id).success || !uuid.safeParse(idempotencyKey).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('duplicate_job_request', {
    p_source_request_id: source.requestId, p_source_project_id: source.projectId,
    p_copy_moodboard: formData.get('moodboard') === 'on', p_copy_files: formData.get('files') === 'on', p_idempotency_key: idempotencyKey,
  });
  if (error || !data) return { message: error?.message === 'not_authorised' ? 'Only your organisation’s managers can request new work.' : 'The copy could not be created. Please try again.' };
  revalidatePath('/requests');
  redirect(`/requests/${(data as { id: string }).id}/edit?step=details&copied=1`);
}

export async function removeReusedFileAction(requestId: string, fileId: string): Promise<ActionState> {
  await requireUser();
  if (!uuid.safeParse(requestId).success || !uuid.safeParse(fileId).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_request_file_reference', { p_job_request_id: requestId, p_file_id: fileId });
  if (error) return { message: 'Could not remove the file.' };
  revalidatePath(`/requests/${requestId}`, 'layout');
  return { ok: true };
}

/** Red Cherry: a repeat project from a previous one (brief + current brand assets only). */
export async function repeatProjectAction(projectId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!uuid.safeParse(projectId).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('repeat_project', { p_project_id: projectId, p_title: String(formData.get('title') ?? '').slice(0, 200) });
  if (error || !data) return { message: 'The repeat project could not be created.' };
  revalidatePath('/admin/projects');
  redirect(`/admin/projects/${(data as { id: string }).id}?created=1`);
}

