'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { parseSteps, reminderError } from '@/lib/reminders';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);

export async function saveProofRemindersAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId)) return { message: 'Invalid request.' };
  const custom = formData.get('schedule') === 'custom';
  const steps = custom ? parseSteps(String(formData.get('steps') ?? '')) : null;
  if (custom && !steps) return { message: reminderError('invalid_reminder_steps') };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_proof_reminders', { p_package_id: pkgId, p_paused: formData.get('paused') === 'on', p_steps: steps as number[] });
  if (error) return { message: reminderError(error.message) };
  revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
  return { ok: true, message: 'Reminder settings saved.' };
}

export async function sendReminderNowAction(projectId: string, pkgId: string, _prev: ActionState, _formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('send_review_reminder_now', { p_package_id: pkgId });
  if (error) return { message: reminderError(error.message) };
  kickOutbox();
  revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
  return { ok: true, message: `Reminder sent to ${data} ${data === 1 ? 'person' : 'people'}.` };
}

export async function saveOrgRemindersAction(orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(orgId)) return { message: 'Invalid request.' };
  const steps = parseSteps(String(formData.get('steps') ?? ''));
  if (!steps) return { message: reminderError('invalid_reminder_steps') };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_organisation_reminders', { p_organisation_id: orgId, p_enabled: formData.get('enabled') === 'on', p_steps: steps });
  if (error) return { message: reminderError(error.message) };
  revalidatePath(`/admin/organisations/${orgId}`);
  return { ok: true, message: 'Reminder defaults saved.' };
}
