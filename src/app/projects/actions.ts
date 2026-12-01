'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin, requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

/** Post a discussion message (client or admin). Attachments must be the author's own uploads. */
export async function postMessageAction(projectId: string, body: string, attachmentIds: string[], idempotencyKey: string): Promise<ActionState> {
  await requireUser();
  const text = body.trim();
  if (!text && attachmentIds.length === 0) return { message: 'Write a message or attach a file.' };
  if (text.length > 20000) return { message: 'Please keep messages under 20,000 characters.' };
  if (![projectId, idempotencyKey, ...attachmentIds].every((v) => uuid.safeParse(v).success)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('post_project_message', {
    p_project_id: projectId, p_body: text, p_idempotency_key: idempotencyKey, p_attachment_ids: attachmentIds,
  });
  if (error) return { message: error.message === 'not_authorised' ? 'You cannot post on this project.' : 'Your message could not be sent.' };
  kickOutbox();
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true };
}

/** Admin: share with / hide from the client. Working files can never be shared (database rule). */
export async function setFileVisibilityAction(fileId: string, visible: boolean, projectId: string): Promise<ActionState> {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_file_visibility', { p_file_id: fileId, p_client_visible: visible });
  if (error) return { message: error.message === 'working_files_are_internal' ? 'Working files are always internal.' : 'Visibility could not be changed.' };
  kickOutbox();
  revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true };
}

export async function addInternalNoteAction(projectId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const body = String(formData.get('body') ?? '').trim();
  if (!body) return { message: 'Write a note.' };
  const supabase = await createClient();
  const { data: p } = await supabase.from('projects').select('organisation_id').eq('id', projectId).single();
  const { error } = await supabase.from('internal_notes').insert({ organisation_id: p!.organisation_id, project_id: projectId, body: body.slice(0, 20000) });
  if (error) return { message: 'The note could not be saved.' };
  revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true, message: 'Note saved (Red Cherry only).' };
}

const projectSchema = z.object({
  title: z.string().trim().min(2, 'Title is too short').max(200),
  description: z.string().trim().max(10000).transform((v) => v || null),
  category_id: z.union([uuid, z.literal('')]).transform((v) => v || null),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  status: z.enum(['new_request', 'awaiting_information', 'accepted', 'in_progress', 'on_hold', 'completed', 'declined', 'archived']),
  requested_completion_date: z.union([z.iso.date(), z.literal('')]).transform((v) => v || null),
  agreed_completion_date: z.union([z.iso.date(), z.literal('')]).transform((v) => v || null),
  assigned_admin_id: z.union([uuid, z.literal('')]).transform((v) => v || null),
});
const KEYS = ['title', 'description', 'category_id', 'priority', 'status', 'requested_completion_date', 'agreed_completion_date', 'assigned_admin_id'];

export async function saveProjectAction(projectId: string | null, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const values = Object.fromEntries(KEYS.map((k) => [k, String(formData.get(k) ?? '')]));
  const parsed = projectSchema.safeParse(values);
  if (!parsed.success) return { message: parsed.error.issues[0].message, values };
  const supabase = await createClient();
  if (!projectId) {
    const org = uuid.safeParse(formData.get('organisation_id'));
    if (!org.success) return { message: 'Choose a client organisation.', values };
    const { data, error } = await supabase.from('projects').insert({ ...parsed.data, organisation_id: org.data }).select('id').single();
    if (error || !data) return { message: 'The project could not be created.', values };
    kickOutbox();
    const { redirect } = await import('next/navigation');
    redirect(`/admin/projects/${data.id}?created=1`);
  }
  const { error } = await supabase.from('projects').update(parsed.data).eq('id', projectId!);
  if (error) return { message: error.message.includes('reserved') ? 'That status is set by the proof and approval workflow (Stage 3).' : 'Changes could not be saved.', values };
  revalidatePath(`/admin/projects/${projectId}`);
  return { ok: true, message: 'Project saved.' };
}

export async function setProjectStatusAction(projectId: string, status: 'archived' | 'in_progress') {
  await requireAdmin();
  const supabase = await createClient();
  await supabase.from('projects').update({ status }).eq('id', projectId);
  revalidatePath(`/admin/projects/${projectId}`);
}

export async function addProjectMemberAction(projectId: string, formData: FormData) {
  await requireAdmin();
  const userId = uuid.parse(formData.get('userId'));
  const supabase = await createClient();
  const { data: p } = await supabase.from('projects').select('organisation_id').eq('id', projectId).single();
  await supabase.from('project_memberships').insert({ project_id: projectId, organisation_id: p!.organisation_id, user_id: userId });
  revalidatePath(`/admin/projects/${projectId}`);
}

export async function removeProjectMemberAction(projectId: string, formData: FormData) {
  await requireAdmin();
  const userId = uuid.parse(formData.get('userId'));
  const supabase = await createClient();
  await supabase.from('project_memberships').delete().eq('project_id', projectId).eq('user_id', userId);
  revalidatePath(`/admin/projects/${projectId}`);
}
