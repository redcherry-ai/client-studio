'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { conceptError } from '@/lib/concepts';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').trim().slice(0, max);
const refresh = (projectId: string, pkgId: string) => {
  revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
  revalidatePath(`/admin/projects/${projectId}`);
};
const fail = (code?: string) => ({ message: conceptError(code && /concepts_published|file_not_in_project|not_a_concept_package/.exec(code)?.[0]) });

export async function saveConceptSettingsAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId)) return { message: 'Invalid request.' };
  const on = (k: string) => formData.get(k) === 'on';
  const supabase = await createClient();
  const { error } = await supabase.from('proof_packages').update({
    concept_allow_multiple: on('multiple'), concept_allow_ranking: on('ranking'), concept_allow_changes: on('changes'),
    concept_allow_none: on('none'), concept_final_restricted: formData.get('final') !== 'anyone',
  }).eq('id', pkgId).eq('project_id', projectId);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true, message: 'Saved.' };
}

const conceptFields = (f: FormData) => ({
  title: text(f, 'title', 120), description: text(f, 'description', 4000) || null,
  rationale: text(f, 'rationale', 4000) || null, reference_note: text(f, 'reference_note', 1000) || null,
});

export async function addConceptAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId)) return { message: 'Invalid request.' };
  const fields = conceptFields(formData);
  if (!fields.title) return { message: 'Give the concept a title.' };
  const supabase = await createClient();
  const { count } = await supabase.from('design_concepts').select('id', { count: 'exact', head: true }).eq('proof_package_id', pkgId);
  if ((count ?? 0) >= 26) return { message: 'That is the maximum number of concepts.' };
  const { error } = await supabase.from('design_concepts').insert({ proof_package_id: pkgId, sort_order: ((count ?? 0) + 1) * 10, ...fields } as never);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true, message: `Added “${fields.title}”. Now upload its files.` };
}

export async function updateConceptAction(projectId: string, pkgId: string, conceptId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, conceptId)) return { message: 'Invalid request.' };
  const fields = conceptFields(formData);
  if (!fields.title) return { message: 'Give the concept a title.' };
  const supabase = await createClient();
  const { error } = await supabase.from('design_concepts').update(fields).eq('id', conceptId).eq('proof_package_id', pkgId);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true, message: 'Saved.' };
}

export async function removeConceptAction(projectId: string, pkgId: string, conceptId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, conceptId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.from('design_concepts').delete().eq('id', conceptId).eq('proof_package_id', pkgId);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function addConceptFileAction(projectId: string, pkgId: string, conceptId: string, fileId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, conceptId, fileId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: c } = await supabase.from('design_concepts').select('id').eq('id', conceptId).eq('proof_package_id', pkgId).maybeSingle();
  if (!c) return { message: 'Invalid request.' };
  const { error } = await supabase.from('design_concept_files').insert({ concept_id: conceptId, file_id: fileId } as never);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function removeConceptFileAction(projectId: string, pkgId: string, conceptId: string, fileId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, conceptId, fileId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.from('design_concept_files').delete().eq('concept_id', conceptId).eq('file_id', fileId);
  if (error) return fail(error.message);
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function publishConceptsAction(projectId: string, pkgId: string, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, idempotencyKey)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('publish_concept_review', { p_package_id: pkgId, p_idempotency_key: idempotencyKey, p_message: text(formData, 'message', 300) });
  if (error) return { message: conceptError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${pkgId}?done=concepts`);
}

/** A chosen concept becomes a normal artwork proof: a new package with a draft version 1 holding the concept's files. */
export async function developConceptAction(projectId: string, pkgId: string, conceptId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ok(projectId, pkgId, conceptId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('develop_concept', { p_concept_id: conceptId });
  if (error || !data) return { message: conceptError(error?.message) };
  refresh(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${(data as { id: string }).id}`);
}
