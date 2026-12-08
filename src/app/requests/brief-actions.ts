'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { briefError } from '@/lib/brief';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

/** Saves the template answers (validated again in the database). */
export async function saveBriefAnswersAction(requestId: string, answers: Record<string, unknown>, next: string): Promise<ActionState> {
  await requireUser();
  if (!uuid.safeParse(requestId).success || typeof answers !== 'object' || answers === null) return { message: 'Invalid request.' };
  if (JSON.stringify(answers).length > 200_000) return { message: 'Your answers are too long to save.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_brief_answers', { p_job_request_id: requestId, p_answers: answers as never });
  if (error) return { message: briefError(error.message, error.details) };
  revalidatePath(`/requests/${requestId}`, 'layout');
  if (next === 'brief' || next === 'details') redirect(`/requests/${requestId}/edit?step=${next}`);
  return { ok: true, message: 'Answers saved.' };
}

export async function chooseTemplateAction(requestId: string, templateId: string): Promise<ActionState> {
  await requireUser();
  if (!uuid.safeParse(requestId).success || !uuid.safeParse(templateId).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_request_brief_template', { p_job_request_id: requestId, p_template_id: templateId });
  if (error) return { message: briefError(error.message) };
  revalidatePath(`/requests/${requestId}`, 'layout');
  return { ok: true };
}
