'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin, requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { brandError } from '@/lib/brand';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const refresh = () => {
  revalidatePath('/brand');
  revalidatePath('/admin/organisations', 'layout');
};
const SECTION = z.enum(['logo', 'guideline', 'imagery', 'approved_creative', 'font', 'other']);

/** Called by the uploader once a file is uploaded: creates the asset (version 1). */
export async function addAssetAction(profileId: string, fileId: string, fields: { section: string; title: string; variant?: string; usage?: string; description?: string }): Promise<ActionState> {
  await requireUser();
  const section = SECTION.safeParse(fields.section);
  const title = (fields.title ?? '').trim();
  if (!ok(profileId, fileId) || !section.success) return { message: 'Invalid request.' };
  if (!title || title.length > 200) return { message: 'Give the asset a name.' };
  const usage = ['print', 'digital', 'both'].includes(fields.usage ?? '') ? fields.usage : undefined;
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_brand_asset', {
    p_brand_profile_id: profileId, p_section: section.data, p_title: title, p_file_id: fileId,
    p_variant: fields.variant?.slice(0, 100) || undefined, p_usage: usage, p_description: fields.description?.slice(0, 2000) || undefined,
  });
  if (error) return { message: brandError(error.message) };
  kickOutbox();
  refresh();
  return { ok: true, message: `“${title}” added.` };
}

export async function replaceAssetAction(assetId: string, fileId: string, note: string): Promise<ActionState> {
  await requireUser();
  if (!ok(assetId, fileId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_brand_asset_version', { p_asset_id: assetId, p_file_id: fileId, p_note: note.slice(0, 1000) || undefined });
  if (error) return { message: brandError(error.message) };
  refresh();
  return { ok: true, message: 'New version added. Earlier versions stay in the history.' };
}

export async function setAssetStatusAction(assetId: string, status: 'approved' | 'archived' | 'pending_verification'): Promise<ActionState> {
  await requireUser();
  if (!ok(assetId) || !['approved', 'archived', 'pending_verification'].includes(status)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_brand_asset_status', { p_asset_id: assetId, p_status: status });
  if (error) return { message: brandError(error.message) };
  refresh();
  return { ok: true };
}

const colourSchema = z.object({
  name: z.string().trim().min(1, 'Name the colour.').max(100),
  hex: z.string().trim().regex(/^#?[0-9A-Fa-f]{6}$/, 'Enter a HEX value like #C6012B.').transform((v) => (v.startsWith('#') ? v : `#${v}`).toUpperCase()),
  rgb: z.string().trim().regex(/^(\d{1,3},\s?\d{1,3},\s?\d{1,3})?$/, 'RGB looks like 198, 1, 43').transform((v) => v || null),
  cmyk: z.string().trim().regex(/^(\d{1,3},\s?\d{1,3},\s?\d{1,3},\s?\d{1,3})?$/, 'CMYK looks like 0, 100, 78, 22').transform((v) => v || null),
  pantone: z.string().trim().max(60).transform((v) => v || null),
  role: z.enum(['primary', 'secondary']),
  usage_notes: z.string().trim().max(1000).transform((v) => v || null),
});

export async function addColourAction(profileId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  if (!ok(profileId, orgId)) return { message: 'Invalid request.' };
  const values = Object.fromEntries(['name', 'hex', 'rgb', 'cmyk', 'pantone', 'role', 'usage_notes'].map((k) => [k, text(formData, k)]));
  const parsed = colourSchema.safeParse({ ...values, role: values.role || 'primary' });
  if (!parsed.success) return { message: parsed.error.issues[0].message, values };
  const supabase = await createClient();
  const { error } = await supabase.from('brand_colours').insert({ organisation_id: orgId, brand_profile_id: profileId, ...parsed.data });
  if (error) return { message: brandError(error.code === '42501' ? 'not_authorised' : undefined), values };
  refresh();
  return { ok: true, message: `${parsed.data.name} added.` };
}

export async function addTypefaceAction(profileId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  if (!ok(profileId, orgId)) return { message: 'Invalid request.' };
  const values = Object.fromEntries(['family', 'role', 'weights', 'usage_notes', 'source_url'].map((k) => [k, text(formData, k)]));
  if (!values.family || values.family.length > 120) return { message: 'Name the typeface.', values };
  if (values.source_url && !/^https:\/\/[^\s]+$/.test(values.source_url)) return { message: 'Font links must start with https://', values };
  const supabase = await createClient();
  const { error } = await supabase.from('brand_typography').insert({
    organisation_id: orgId, brand_profile_id: profileId, family: values.family, role: ['primary', 'secondary', 'other'].includes(values.role) ? values.role : 'primary',
    weights: values.weights.slice(0, 200) || null, usage_notes: values.usage_notes.slice(0, 1000) || null, source_url: values.source_url || null,
  });
  if (error) return { message: error.code === '23514' ? 'That font link is not allowed (https and a public address only).' : brandError(undefined), values };
  refresh();
  return { ok: true, message: `${values.family} added.` };
}

export async function addMessageAction(profileId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  if (!ok(profileId, orgId)) return { message: 'Invalid request.' };
  const kind = text(formData, 'kind');
  const body = text(formData, 'body');
  if (!['tagline', 'description', 'tone', 'key_message', 'preferred_language', 'avoid_terms'].includes(kind)) return { message: 'Choose a type.' };
  if (!body || body.length > 4000) return { message: 'Write the wording (up to 4,000 characters).', values: { kind, body } };
  const supabase = await createClient();
  const { error } = await supabase.from('brand_messaging').insert({ organisation_id: orgId, brand_profile_id: profileId, kind: kind as 'tagline', body });
  if (error) return { message: brandError(undefined), values: { kind, body } };
  refresh();
  return { ok: true, message: `Added: “${body.slice(0, 40)}”` };
}

export async function deleteBrandRowAction(table: 'brand_colours' | 'brand_typography' | 'brand_messaging', id: string): Promise<ActionState> {
  await requireUser();
  if (!ok(id) || !['brand_colours', 'brand_typography', 'brand_messaging'].includes(table)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) return { message: brandError(undefined) };
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Reuse in job requests and projects
// ---------------------------------------------------------------------------
export async function referenceAssetAction(assetId: string, target: { jobRequestId?: string; projectId?: string }, path: string): Promise<ActionState> {
  await requireUser();
  if (!ok(assetId) || (target.jobRequestId && !ok(target.jobRequestId)) || (target.projectId && !ok(target.projectId))) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('reference_brand_asset', { p_asset_id: assetId, p_job_request_id: target.jobRequestId, p_project_id: target.projectId });
  if (error) return { message: brandError(error.message) };
  revalidatePath(path);
  return { ok: true };
}

export async function removeReferenceAction(referenceId: string, path: string): Promise<ActionState> {
  await requireUser();
  if (!ok(referenceId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_brand_asset_reference', { p_reference_id: referenceId });
  if (error) return { message: brandError(error.message) };
  revalidatePath(path);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Red Cherry only
// ---------------------------------------------------------------------------
export async function createBrandAction(orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(orgId)) return { message: 'Invalid request.' };
  const name = text(formData, 'name');
  if (!name || name.length > 200) return { message: 'Name the brand.' };
  const supabase = await createClient();
  const { error } = await supabase.from('brand_profiles').insert({
    organisation_id: orgId, name, description: text(formData, 'description').slice(0, 2000) || null, restricted: formData.get('restricted') === 'on',
  });
  if (error) return { message: 'The brand could not be created.' };
  refresh();
  return { ok: true, message: `Brand “${name}” created.` };
}

export async function updateBrandSettingsAction(profileId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(profileId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.from('brand_profiles').update({
    restricted: formData.get('restricted') === 'on', clients_can_edit: formData.get('clients_can_edit') === 'on',
  }).eq('id', profileId);
  if (error) return { message: 'Settings could not be saved.' };
  refresh();
  return { ok: true, message: 'Saved.' };
}

export async function setBrandMemberAction(profileId: string, orgId: string, userId: string, member: boolean): Promise<ActionState> {
  await requireAdmin();
  if (!ok(profileId, orgId, userId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = member
    ? await supabase.from('brand_profile_members').insert({ brand_profile_id: profileId, organisation_id: orgId, user_id: userId })
    : await supabase.from('brand_profile_members').delete().eq('brand_profile_id', profileId).eq('user_id', userId);
  if (error) return { message: 'Could not update access.' };
  refresh();
  return { ok: true };
}

export async function promoteFileAction(fileId: string, profileId: string, projectPath: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const section = SECTION.safeParse(text(formData, 'section'));
  const title = text(formData, 'title');
  if (!ok(fileId, profileId) || !section.success) return { message: 'Invalid request.' };
  if (!title) return { message: 'Give the asset a name.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('promote_file_to_brand_hub', { p_file_id: fileId, p_brand_profile_id: profileId, p_section: section.data, p_title: title.slice(0, 200) });
  if (error) return { message: brandError(error.message) };
  refresh();
  revalidatePath(projectPath);
  return { ok: true, message: `Added to the Brand Hub as “${title}”.` };
}
