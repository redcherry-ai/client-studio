'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { onboardingError } from '@/lib/onboarding';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const refresh = () => { revalidatePath('/admin/onboarding'); revalidatePath('/admin/organisations', 'layout'); };
const SECTIONS = ['logo', 'guideline', 'imagery', 'approved_creative', 'font', 'other'] as const;

export async function createTemplateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(formData, 'name');
  if (!name || name.length > 200) return { message: 'Give the checklist a name.' };
  const supabase = await createClient();
  const { error } = await supabase.from('onboarding_templates').insert({ name, description: text(formData, 'description').slice(0, 2000) || null });
  if (error) return { message: 'Could not save the checklist.' };
  refresh();
  return { ok: true, message: 'Checklist created. Add its items below.' };
}

const itemSchema = z.object({
  title: z.string().trim().min(1, 'Give the item a title.').max(200),
  help_text: z.string().trim().max(2000),
  kind: z.enum(['task', 'upload', 'confirm']),
  required: z.boolean(),
  brand_section: z.enum(SECTIONS).nullable(),
});

export async function addItemAction(templateId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!uuid.safeParse(templateId).success) return { message: 'Invalid request.' };
  const kind = text(formData, 'kind');
  const parsed = itemSchema.safeParse({
    title: text(formData, 'title'), help_text: text(formData, 'help_text'), kind, required: formData.get('required') === 'on',
    brand_section: kind === 'upload' ? (text(formData, 'brand_section') || 'other') : null,
  });
  if (!parsed.success) return { message: parsed.error.issues[0]?.message ?? 'Please check the item.' };
  const supabase = await createClient();
  const { data: last } = await supabase.from('onboarding_template_items').select('sort_order').eq('template_id', templateId).order('sort_order', { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from('onboarding_template_items').insert({ template_id: templateId, sort_order: (last?.sort_order ?? 0) + 1, ...parsed.data, help_text: parsed.data.help_text || null });
  if (error) return { message: 'Could not add the item.' };
  refresh();
  return { ok: true, message: 'Item added.' };
}

export async function removeItemAction(itemId: string): Promise<void> {
  await requireAdmin();
  if (!uuid.safeParse(itemId).success) return;
  const supabase = await createClient();
  await supabase.from('onboarding_template_items').delete().eq('id', itemId);   // checklists already given to clients keep their own copy
  refresh();
}

export async function archiveTemplateAction(templateId: string): Promise<void> {
  await requireAdmin();
  if (!uuid.safeParse(templateId).success) return;
  const supabase = await createClient();
  await supabase.from('onboarding_templates').update({ archived_at: new Date().toISOString() }).eq('id', templateId);
  refresh();
}

export async function assignOnboardingAction(orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const templateId = text(formData, 'template');
  if (!uuid.safeParse(orgId).success || !uuid.safeParse(templateId).success) return { message: 'Choose a checklist.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('assign_onboarding', { p_organisation_id: orgId, p_template_id: templateId });
  if (error) return { message: onboardingError(error.message) };
  kickOutbox();
  refresh();
  return { ok: true, message: 'Checklist added. The client’s managers have been emailed.' };
}
