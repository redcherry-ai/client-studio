'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { brandError } from '@/lib/brand';
import { onboardingError } from '@/lib/onboarding';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const refresh = () => { revalidatePath('/onboarding'); revalidatePath('/dashboard'); revalidatePath('/admin/organisations', 'layout'); revalidatePath('/brand'); };

/** Tick, mark not applicable, or reopen an item. The database checks who may do this. */
export async function updateTaskAction(taskId: string, status: 'open' | 'done' | 'skipped', note?: string): Promise<ActionState> {
  await requireUser();
  if (!uuid.safeParse(taskId).success || !['open', 'done', 'skipped'].includes(status)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_onboarding_task', { p_task_id: taskId, p_status: status, p_note: note?.slice(0, 2000) || undefined });
  if (error) return { message: onboardingError(error.message) };
  kickOutbox();
  refresh();
  return { ok: true };
}

/** An upload item: the file becomes a Brand Hub asset (awaiting Red Cherry's check) and the item is ticked. */
export async function uploadForTaskAction(taskId: string, profileId: string, fileId: string, filename: string): Promise<ActionState> {
  await requireUser();
  if (![taskId, profileId, fileId].every((x) => uuid.safeParse(x).success)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: task } = await supabase.from('organisation_onboarding_tasks').select('id, title, brand_section, kind').eq('id', taskId).maybeSingle();
  if (!task || task.kind !== 'upload' || !task.brand_section) return { message: 'Invalid request.' };
  const title = filename.replace(/\.[^.]+$/, '').slice(0, 200) || task.title;
  const { data: asset, error } = await supabase.rpc('add_brand_asset', { p_brand_profile_id: profileId, p_section: task.brand_section, p_title: title, p_file_id: fileId });
  if (error || !asset) return { message: brandError(error?.message) };
  const done = await supabase.rpc('update_onboarding_task', { p_task_id: taskId, p_status: 'done', p_brand_asset_id: (asset as { id: string }).id });
  if (done.error) return { message: onboardingError(done.error.message) };
  kickOutbox();
  refresh();
  return { ok: true, message: `“${title}” added to your Brand Hub.` };
}
