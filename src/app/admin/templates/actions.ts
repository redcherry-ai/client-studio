'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { FIELD_TYPES, briefError } from '@/lib/brief';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const refresh = (id?: string) => {
  revalidatePath('/admin/templates');
  if (id) revalidatePath(`/admin/templates/${id}`);
};

/** "Business or brand name" → business_or_brand_name (unique within the template). */
function keyFrom(label: string, taken: Set<string>) {
  let base = label.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'question';
  if (!/^[a-z]/.test(base)) base = `q_${base}`.slice(0, 40);
  let key = base;
  for (let i = 2; taken.has(key); i++) key = `${base}_${i}`;
  return key;
}

const fieldSchema = z.object({
  label: z.string().trim().min(1, 'Write the question.').max(300),
  type: z.enum(Object.keys(FIELD_TYPES) as [keyof typeof FIELD_TYPES, ...Array<keyof typeof FIELD_TYPES>]),
  help_text: z.string().trim().max(1000).transform((v) => v || null),
  required: z.boolean(),
  visual_optional: z.boolean(),
  options: z.array(z.string().trim().min(1).max(200)).max(50),
});
function readField(f: FormData) {
  return fieldSchema.safeParse({
    label: text(f, 'label'), type: text(f, 'type'), help_text: text(f, 'help_text'),
    required: f.get('required') === 'on', visual_optional: f.get('visual_optional') === 'on',
    options: text(f, 'options').split('\n').map((o) => o.trim()).filter(Boolean),
  });
}

export async function createTemplateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(formData, 'name');
  if (name.length < 2 || name.length > 120) return { message: 'Give the template a name.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('brief_templates').insert({ name, description: text(formData, 'description').slice(0, 1000) || null }).select('id').single();
  if (error || !data) return { message: 'The template could not be created.' };
  refresh();
  redirect(`/admin/templates/${data.id}`);
}

export async function updateTemplateAction(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(formData, 'name');
  if (!ok(id) || name.length < 2 || name.length > 120) return { message: 'Give the template a name.' };
  const supabase = await createClient();
  const { error } = await supabase.from('brief_templates').update({ name, description: text(formData, 'description').slice(0, 1000) || null }).eq('id', id);
  if (error) return { message: 'Could not save.' };
  refresh(id);
  return { ok: true, message: 'Saved. Publish to make the change live.' };
}

export async function setCategoriesAction(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const chosen = formData.getAll('category').map(String);
  if (!ok(id, ...chosen)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: current } = await supabase.from('brief_template_categories').select('category_id').eq('template_id', id);
  const have = new Set((current ?? []).map((c) => c.category_id));
  const remove = [...have].filter((c) => !chosen.includes(c));
  const add = chosen.filter((c) => !have.has(c));
  if (remove.length) await supabase.from('brief_template_categories').delete().eq('template_id', id).in('category_id', remove);
  if (add.length) {
    const { error } = await supabase.from('brief_template_categories').insert(add.map((category_id) => ({ template_id: id, category_id })));
    if (error) return { message: 'Could not save the categories.' };
  }
  refresh(id);
  return { ok: true, message: 'Categories saved (takes effect immediately for published templates).' };
}

export async function addFieldAction(templateId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(templateId)) return { message: 'Invalid request.' };
  const parsed = readField(formData);
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data: existing } = await supabase.from('brief_template_fields').select('key, sort_order').eq('template_id', templateId);
  const key = keyFrom(parsed.data.label, new Set((existing ?? []).map((e) => e.key)));
  const sort = Math.max(0, ...(existing ?? []).map((e) => e.sort_order)) + 10;
  const { error } = await supabase.from('brief_template_fields').insert({ template_id: templateId, key, sort_order: sort, ...parsed.data });
  if (error) return { message: 'The question could not be added.' };
  refresh(templateId);
  return { ok: true, message: `Added “${parsed.data.label}”.` };
}

export async function updateFieldAction(templateId: string, fieldId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(templateId, fieldId)) return { message: 'Invalid request.' };
  const parsed = readField(formData);
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from('brief_template_fields').update(parsed.data).eq('id', fieldId).eq('template_id', templateId);
  if (error) return { message: 'Could not save the question.' };
  refresh(templateId);
  return { ok: true, message: 'Saved.' };
}

export async function deleteFieldAction(templateId: string, fieldId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(templateId, fieldId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  await supabase.from('brief_template_fields').delete().eq('id', fieldId).eq('template_id', templateId);
  refresh(templateId);
  return { ok: true };
}

export async function moveFieldAction(templateId: string, fieldId: string, direction: -1 | 1): Promise<ActionState> {
  await requireAdmin();
  if (!ok(templateId, fieldId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data } = await supabase.from('brief_template_fields').select('id, sort_order').eq('template_id', templateId).order('sort_order').order('key');
  const list = data ?? [];
  const i = list.findIndex((f) => f.id === fieldId);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true };
  // Renumber so every question has a distinct position, then swap the two.
  const order = list.map((f) => f.id);
  [order[i], order[j]] = [order[j], order[i]];
  for (const [n, id] of order.entries()) await supabase.from('brief_template_fields').update({ sort_order: (n + 1) * 10 }).eq('id', id);
  refresh(templateId);
  return { ok: true };
}

export async function publishTemplateAction(id: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('publish_brief_template', { p_template_id: id });
  if (error) return { message: briefError(error.message, error.details) };
  refresh(id);
  return { ok: true, message: 'Published. New requests now use these questions; requests already started keep the version they began with.' };
}

export async function duplicateTemplateAction(id: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: src } = await supabase.from('brief_templates').select('name').eq('id', id).single();
  const { data, error } = await supabase.rpc('duplicate_brief_template', { p_template_id: id, p_name: `${src?.name ?? 'Template'} (copy)`.slice(0, 120) });
  if (error || !data) return { message: 'Could not duplicate.' };
  refresh();
  redirect(`/admin/templates/${(data as { id: string }).id}`);
}

export async function archiveTemplateAction(id: string, archived: boolean): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_brief_template_archived', { p_template_id: id, p_archived: archived });
  if (error) return { message: error.message === 'fallback_template_required' ? 'The General template is the fallback for every category, so it cannot be archived.' : 'Could not change the template.' };
  refresh(id);
  return { ok: true };
}
