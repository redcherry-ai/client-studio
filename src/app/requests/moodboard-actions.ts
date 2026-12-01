'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

/*
 * Mood board actions — all run AS THE USER. The database decides who may edit
 * (can_edit_moodboard), keeps identity columns immutable, and after submission
 * refuses hard deletes (items are soft-removed and kept for Red Cherry).
 */
type Result = { ok: boolean; message?: string; id?: string };
const done = (path?: string): Result => { if (path) revalidatePath(path, 'layout'); return { ok: true }; };

const urlSchema = z.string().trim().max(2000).refine((u) => {
  try {
    const p = new URL(u);
    return (p.protocol === 'https:' || p.protocol === 'http:') && !/[\s<>"'`]/.test(u);
  } catch {
    return false;
  }
}, 'Please enter a full web address starting with https://');

/** Ensure the request has a mood board; returns its id. */
export async function ensureMoodboardAction(requestId: string): Promise<Result> {
  await requireUser();
  const supabase = await createClient();
  const { data: existing } = await supabase.from('project_moodboards').select('id').eq('job_request_id', requestId).maybeSingle();
  if (existing) return { ok: true, id: existing.id };
  const { data: req } = await supabase.from('job_requests').select('organisation_id').eq('id', requestId).single();
  if (!req) return { ok: false, message: 'Request not found.' };
  const { data, error } = await supabase.from('project_moodboards')
    .insert({ organisation_id: req.organisation_id, job_request_id: requestId, title: 'Mood board' }).select('id').single();
  if (error || !data) return { ok: false, message: 'The mood board could not be created.' };
  return { ok: true, id: data.id };
}

async function boardOrg(boardId: string) {
  const supabase = await createClient();
  const { data } = await supabase.from('project_moodboards').select('organisation_id, items:moodboard_items(sort_order)').eq('id', boardId).single();
  return { supabase, org: data?.organisation_id as string | undefined, next: Math.max(0, ...(data?.items ?? []).map((i) => i.sort_order)) + 10 };
}

export async function addLinkItemAction(boardId: string, url: string, caption: string, path?: string): Promise<Result> {
  await requireUser();
  const parsed = urlSchema.safeParse(url);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { supabase, org, next } = await boardOrg(boardId);
  if (!org) return { ok: false, message: 'Mood board not found.' };
  const { error } = await supabase.from('moodboard_items').insert({
    organisation_id: org, moodboard_id: boardId, item_type: 'external_link', external_url: parsed.data,
    caption: caption.trim().slice(0, 300) || null, sort_order: next,
  });
  return error ? { ok: false, message: 'That link could not be added.' } : done(path);
}

export async function addImageItemAction(boardId: string, fileId: string, path?: string): Promise<Result> {
  await requireUser();
  if (!uuid.safeParse(fileId).success) return { ok: false };
  const { supabase, org, next } = await boardOrg(boardId);
  if (!org) return { ok: false, message: 'Mood board not found.' };
  const { error } = await supabase.from('moodboard_items').insert({
    organisation_id: org, moodboard_id: boardId, item_type: 'uploaded_image', project_file_id: fileId, sort_order: next,
  });
  return error ? { ok: false, message: 'That image could not be added.' } : done(path);
}

const notes = z.object({ caption: z.string().max(300), likes_notes: z.string().max(2000), dislikes_notes: z.string().max(2000) });

export async function updateItemAction(itemId: string, fields: { caption: string; likes_notes: string; dislikes_notes: string }, path?: string): Promise<Result> {
  await requireUser();
  const parsed = notes.safeParse(fields);
  if (!parsed.success) return { ok: false, message: 'Notes are too long.' };
  const supabase = await createClient();
  const t = (v: string) => v.trim() || null;
  const clean = { caption: t(parsed.data.caption), likes_notes: t(parsed.data.likes_notes), dislikes_notes: t(parsed.data.dislikes_notes) };
  const { data } = await supabase.from('moodboard_items').update(clean).eq('id', itemId).select('id');
  return data?.length ? done(path) : { ok: false, message: 'You can no longer edit this item.' };
}

export async function removeItemAction(itemId: string, path?: string): Promise<Result> {
  await requireUser();
  const supabase = await createClient();
  const { data: item } = await supabase.from('moodboard_items').select('id, project_file_id, board:project_moodboards!inner(status)').eq('id', itemId).single();
  if (!item) return { ok: false };
  if (item.board.status === 'draft') {
    await supabase.from('moodboard_items').delete().eq('id', itemId);
    if (item.project_file_id) {
      const { removeFileAction } = await import('@/app/files/actions');
      await removeFileAction(item.project_file_id);
    }
  } else {
    // Submitted boards keep removed items for Red Cherry to see.
    await supabase.from('moodboard_items').update({ removed_at: new Date().toISOString() }).eq('id', itemId);
  }
  return done(path);
}

export async function reorderItemsAction(boardId: string, itemIds: string[], path?: string): Promise<Result> {
  await requireUser();
  if (!itemIds.every((i) => uuid.safeParse(i).success)) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reorder_moodboard_items', { p_moodboard_id: boardId, p_item_ids: itemIds });
  return error ? { ok: false, message: 'The new order could not be saved.' } : done(path);
}

export async function sendMoodboardChangesAction(boardId: string, summary: string, path?: string): Promise<Result> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_moodboard_changes', { p_moodboard_id: boardId, p_summary: summary.slice(0, 1000) });
  if (error) return { ok: false, message: error.message === 'moodboard_no_changes' ? 'There are no new changes to send.' : 'Your changes could not be sent.' };
  kickOutbox();
  return done(path);
}
