'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { checklistError } from '@/lib/checklists';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const refresh = (id?: string) => {
  revalidatePath('/admin/checklists');
  if (id) revalidatePath(`/admin/checklists/${id}`);
};

const itemSchema = z.object({
  label: z.string().trim().min(1, 'Write the item.').max(300),
  notes: z.string().trim().max(1000).transform((v) => v || null),
  required: z.boolean(),
  allow_na: z.boolean(),
  na_reason_required: z.boolean(),
});
const readItem = (f: FormData) => {
  const r = itemSchema.safeParse({
    label: text(f, 'label'), notes: text(f, 'notes'), required: f.get('required') === 'on',
    allow_na: f.get('allow_na') === 'on', na_reason_required: f.get('na_reason_required') === 'on',
  });
  if (r.success && !r.data.allow_na) r.data.na_reason_required = false;
  return r;
};

export async function createChecklistAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(formData, 'name');
  const audience = text(formData, 'audience');
  if (name.length < 2 || name.length > 120) return { message: 'Give the checklist a name.' };
  if (!['client', 'internal'].includes(audience)) return { message: 'Choose who completes it.' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('approval_checklist_templates')
    .insert({ name, audience, description: text(formData, 'description').slice(0, 1000) || null }).select('id').single();
  if (error || !data) return { message: 'The checklist could not be created.' };
  refresh();
  redirect(`/admin/checklists/${data.id}`);
}

export async function updateChecklistAction(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(formData, 'name');
  if (!ok(id) || name.length < 2 || name.length > 120) return { message: 'Give the checklist a name.' };
  const supabase = await createClient();
  const { error } = await supabase.from('approval_checklist_templates').update({ name, description: text(formData, 'description').slice(0, 1000) || null }).eq('id', id);
  if (error) return { message: 'Could not save.' };
  refresh(id);
  return { ok: true, message: 'Saved. Publish to use the change on newly published proofs.' };
}

export async function addItemAction(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const parsed = readItem(formData);
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { data: existing } = await supabase.from('approval_checklist_items').select('sort_order').eq('template_id', id);
  const sort = Math.max(0, ...(existing ?? []).map((e) => e.sort_order)) + 10;
  const { error } = await supabase.from('approval_checklist_items').insert({ template_id: id, sort_order: sort, ...parsed.data });
  if (error) return { message: 'The item could not be added.' };
  refresh(id);
  return { ok: true, message: `Added “${parsed.data.label}”.` };
}

export async function updateItemAction(id: string, itemId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id, itemId)) return { message: 'Invalid request.' };
  const parsed = readItem(formData);
  if (!parsed.success) return { message: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from('approval_checklist_items').update(parsed.data).eq('id', itemId).eq('template_id', id);
  if (error) return { message: 'Could not save the item.' };
  refresh(id);
  return { ok: true, message: 'Saved.' };
}

export async function deleteItemAction(id: string, itemId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id, itemId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  await supabase.from('approval_checklist_items').delete().eq('id', itemId).eq('template_id', id);
  refresh(id);
  return { ok: true };
}

export async function moveItemAction(id: string, itemId: string, direction: -1 | 1): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id, itemId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data } = await supabase.from('approval_checklist_items').select('id').eq('template_id', id).order('sort_order').order('label');
  const order = (data ?? []).map((r) => r.id);
  const i = order.indexOf(itemId);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= order.length) return { ok: true };
  [order[i], order[j]] = [order[j], order[i]];
  for (const [n, rid] of order.entries()) await supabase.from('approval_checklist_items').update({ sort_order: (n + 1) * 10 }).eq('id', rid);
  refresh(id);
  return { ok: true };
}

export async function publishChecklistAction(id: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('publish_approval_checklist', { p_template_id: id });
  if (error) return { message: checklistError(error.message) ?? 'Could not publish.' };
  refresh(id);
  return { ok: true, message: 'Published. Proof versions published from now on use this checklist; earlier versions keep theirs.' };
}

export async function archiveChecklistAction(id: string, archived: boolean): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_approval_checklist_archived', { p_template_id: id, p_archived: archived });
  if (error) return { message: 'Could not change the checklist.' };
  refresh(id);
  return { ok: true };
}

export async function duplicateChecklistAction(id: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(id)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: src } = await supabase.from('approval_checklist_templates').select('name, description, audience').eq('id', id).single();
  const { data: items } = await supabase.from('approval_checklist_items').select('label, notes, required, allow_na, na_reason_required, sort_order').eq('template_id', id);
  if (!src) return { message: 'Not found.' };
  const { data: copy, error } = await supabase.from('approval_checklist_templates')
    .insert({ name: `${src.name} (copy)`.slice(0, 120), description: src.description, audience: src.audience }).select('id').single();
  if (error || !copy) return { message: 'Could not duplicate.' };
  if (items?.length) await supabase.from('approval_checklist_items').insert(items.map((i) => ({ ...i, template_id: copy.id })));
  refresh();
  redirect(`/admin/checklists/${copy.id}`);
}

/** Decision F4: each category's default client and internal checklist. */
export async function setCategoryDefaultsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: categories }, { data: published }] = await Promise.all([
    supabase.from('project_categories').select('id'),
    supabase.from('approval_checklist_templates').select('id, audience').eq('status', 'published'),
  ]);
  for (const c of categories ?? []) {
    for (const audience of ['client', 'internal'] as const) {
      const value = text(formData, `${audience}_${c.id}`);
      if (value && !(published ?? []).some((p) => p.id === value && p.audience === audience)) return { message: 'Choose published checklists only.' };
      const { error } = value
        ? await supabase.from('approval_checklist_category_defaults').upsert({ category_id: c.id, audience, template_id: value })
        : await supabase.from('approval_checklist_category_defaults').delete().eq('category_id', c.id).eq('audience', audience);
      if (error) return { message: 'The defaults could not be saved.' };
    }
  }
  refresh();
  return { ok: true, message: 'Defaults saved. They apply to proof versions published from now on.' };
}
