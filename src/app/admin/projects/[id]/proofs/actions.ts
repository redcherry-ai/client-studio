'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { approvalError, finalFilesError, publishError } from '@/lib/proofs';
import { readChecklist } from '@/lib/checklists';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ids = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const refresh = (projectId: string, pkgId?: string) => {
  revalidatePath(`/admin/projects/${projectId}`);
  if (pkgId) revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
};
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

const packageSchema = z.object({
  title: z.string().trim().min(2, 'Give the proof a title (at least 2 characters).').max(200),
  description: z.string().trim().max(5000),
  proof_type: z.enum(['artwork', 'website_preview', 'concept_selection']),
  website_name: z.string().trim().max(200),
  staging_origin: z.string().trim().max(2000),
});

export async function createPackageAction(projectId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId)) return { message: 'Invalid request.' };
  const values = Object.fromEntries(['title', 'description', 'proof_type', 'website_name', 'staging_origin'].map((k) => [k, text(formData, k)]));
  const parsed = packageSchema.safeParse(values);
  if (!parsed.success) return { message: parsed.error.issues[0].message, values };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_proof_package', {
    p_project_id: projectId, p_title: v.title, p_description: v.description || undefined, p_proof_type: v.proof_type,
    p_website_name: v.website_name || undefined, p_staging_origin: v.staging_origin || undefined,
  });
  if (error) return { message: publishError(error.message), values };
  refresh(projectId);
  redirect(`/admin/projects/${projectId}/proofs/${(data as { id: string }).id}`);
}

/** Create the draft (if there is none) or save its details. */
export async function saveDraftAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId)) return { message: 'Invalid request.' };
  const values = Object.fromEntries(['notes', 'change_summary', 'requested_review_date', 'preview_url', 'deployment_ref', 'source_revision'].map((k) => [k, text(formData, k)]));
  if (values.change_summary.length > 2000) return { message: 'Please keep the summary of changes under 2,000 characters.', values };
  if (values.notes.length > 10000) return { message: 'Please keep notes under 10,000 characters.', values };
  if (values.requested_review_date && !z.iso.date().safeParse(values.requested_review_date).success) return { message: 'Choose a valid date.', values };
  if (values.deployment_ref.length > 200 || values.source_revision.length > 200) return { message: 'References must be under 200 characters.', values };
  const supabase = await createClient();
  const { data: saved, error } = await supabase.rpc('save_draft_version', {
    p_package_id: pkgId, p_notes: values.notes || undefined, p_requested_review_date: values.requested_review_date || undefined,
    p_preview_url: values.preview_url || undefined, p_deployment_ref: values.deployment_ref || undefined, p_source_revision: values.source_revision || undefined,
  });
  if (error) return { message: publishError(error.message), values };
  if (formData.has('change_summary')) {
    const { error: sumError } = await supabase.rpc('set_version_change_summary', { p_version_id: (saved as { id: string }).id, p_summary: values.change_summary });
    if (sumError) return { message: publishError(sumError.message), values };
  }
  refresh(projectId, pkgId);
  return { ok: true, message: 'Draft saved. The client cannot see it until you publish.' };
}

export async function startDraftAction(projectId: string, pkgId: string): Promise<void> {
  await requireAdmin();
  if (!ids(projectId, pkgId)) return;
  const supabase = await createClient();
  await supabase.rpc('save_draft_version', { p_package_id: pkgId });
  refresh(projectId, pkgId);
}

export async function addVersionFileAction(projectId: string, pkgId: string, versionId: string, fileId: string, role: string): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId, fileId) || !['artwork', 'screenshot', 'supporting_pdf'].includes(role)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_version_file', { p_version_id: versionId, p_file_id: fileId, p_role: role });
  if (error) return { message: publishError(error.message) };
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function removeVersionFileAction(projectId: string, pkgId: string, versionId: string, fileId: string): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId, fileId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('remove_version_file', { p_version_id: versionId, p_file_id: fileId });
  if (error) return { message: publishError(error.message.includes('immutable') ? 'published_artwork_is_immutable' : error.message) };
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function discardDraftAction(projectId: string, pkgId: string, versionId: string): Promise<void> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId)) return;
  const supabase = await createClient();
  await supabase.rpc('discard_draft_version', { p_version_id: versionId });
  refresh(projectId, pkgId);
}

/** Idempotent: the key is generated when the page renders, so a double-click or retry publishes once. */
export async function publishAction(projectId: string, pkgId: string, versionId: string, idempotencyKey: string, _prev: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId, idempotencyKey)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('publish_artwork_version', { p_version_id: versionId, p_idempotency_key: idempotencyKey });
  if (error) return { message: publishError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${pkgId}?published=${(data as { version_number: number }).version_number}`);
}

export async function setReviewersAction(projectId: string, pkgId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const chosen = formData.getAll('reviewer').map(String);
  if (!ids(projectId, pkgId, orgId, ...chosen)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: current } = await supabase.from('proof_package_reviewers').select('user_id').eq('proof_package_id', pkgId);
  const have = new Set((current ?? []).map((r) => r.user_id));
  const remove = [...have].filter((u) => !chosen.includes(u));
  const add = chosen.filter((u) => !have.has(u));
  if (remove.length) {
    const { error } = await supabase.from('proof_package_reviewers').delete().eq('proof_package_id', pkgId).in('user_id', remove);
    if (error) return { message: 'Reviewers could not be updated.' };
  }
  if (add.length) {
    const { error } = await supabase.from('proof_package_reviewers').insert(add.map((user_id) => ({ proof_package_id: pkgId, organisation_id: orgId, user_id })));
    if (error) return { message: 'Reviewers could not be updated.' };
  }
  refresh(projectId, pkgId);
  return { ok: true, message: chosen.length ? 'Reviewers saved.' : 'Everyone with access to the project will be asked to review.' };
}

/** Grant approval authority for this proof only (organisation- and project-wide grants are on the client page). */
export async function grantPackageApproverAction(projectId: string, pkgId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const userId = text(formData, 'userId');
  if (!ids(projectId, pkgId, orgId, userId)) return { message: 'Choose a person.' };
  const supabase = await createClient();
  const { error } = await supabase.from('artwork_approval_permissions')
    .insert({ organisation_id: orgId, user_id: userId, project_id: projectId, proof_package_id: pkgId });
  if (error) return { message: error.code === '23505' ? 'That person can already approve this proof.' : 'Approval authority could not be granted.' };
  refresh(projectId, pkgId);
  return { ok: true, message: 'Approval authority granted for this proof.' };
}

export async function revokeApproverAction(projectId: string, pkgId: string, permissionId: string): Promise<void> {
  await requireAdmin();
  if (!ids(projectId, pkgId, permissionId)) return;
  const supabase = await createClient();
  await supabase.from('artwork_approval_permissions').update({ revoked_at: new Date().toISOString(), revoke_reason: 'Removed from this proof' }).eq('id', permissionId);
  refresh(projectId, pkgId);
}

export async function setStagingCredentialsAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId)) return { message: 'Invalid request.' };
  const username = text(formData, 'username');
  const password = String(formData.get('password') ?? '');
  if (!password) return { message: 'Enter the staging password.' };
  if (username.length > 200 || password.length > 500) return { message: 'Those details are too long.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_staging_credentials', { p_package_id: pkgId, p_username: username, p_password: password });
  if (error) return { message: 'The staging login could not be saved.' };
  refresh(projectId, pkgId);
  return { ok: true, message: 'Staging login saved (encrypted). Clients can reveal it once the preview is published; every reveal is logged.' };
}

export async function addWebsitePageAction(projectId: string, pkgId: string, orgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, orgId)) return { message: 'Invalid request.' };
  const title = text(formData, 'title');
  let path = text(formData, 'path');
  if (!path.startsWith('/')) path = `/${path}`;
  if (!title || title.length > 200) return { message: 'Give the page a name.', values: { title, path } };
  if (!/^\/[^\s<>"'`\\]*$/.test(path) || path.length > 500) return { message: 'Enter the page path, e.g. /about-us', values: { title, path } };
  const supabase = await createClient();
  const { count } = await supabase.from('website_pages').select('*', { count: 'exact', head: true }).eq('proof_package_id', pkgId);
  const { error } = await supabase.from('website_pages').insert({ organisation_id: orgId, proof_package_id: pkgId, title, path, sort_order: (count ?? 0) + 1 });
  if (error) return { message: error.code === '23505' ? 'That page is already listed.' : 'The page could not be added.', values: { title, path } };
  refresh(projectId, pkgId);
  return { ok: true, message: `Added ${path}` };
}

export async function archiveWebsitePageAction(projectId: string, pkgId: string, pageId: string): Promise<void> {
  await requireAdmin();
  if (!ids(projectId, pkgId, pageId)) return;
  const supabase = await createClient();
  await supabase.from('website_pages').update({ archived_at: new Date().toISOString() }).eq('id', pageId);
  refresh(projectId, pkgId);
}

const FEEDBACK_STATUSES = ['acknowledged', 'in_progress', 'resolved'] as const;
const statusError = (code?: string) =>
  code === 'version_superseded' ? 'A newer version has replaced this one, so its feedback cannot be reopened.'
  : code === 'version_approved' ? 'This version has been approved, so its feedback cannot be reopened.'
  : code === 'invalid_feedback_transition' ? 'That status change is not allowed.' : 'The status could not be changed.';

/** Audited in the database (feedback.status_changed). No email is sent for status changes. */
export async function setFeedbackStatusAction(projectId: string, pkgId: string, feedbackId: string, status: string): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, feedbackId) || !FEEDBACK_STATUSES.includes(status as never)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_feedback_status', { p_feedback_id: feedbackId, p_status: status as 'resolved' });
  if (error) return { message: statusError(error.message) };
  refresh(projectId, pkgId);
  revalidatePath('/admin/feedback');
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  return { ok: true };
}

export async function setFeedbackItemStatusAction(projectId: string, pkgId: string, itemId: string, status: string): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, itemId) || !FEEDBACK_STATUSES.includes(status as never)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_feedback_item_status', { p_item_id: itemId, p_status: status as 'resolved' });
  if (error) return { message: statusError(error.message) };
  refresh(projectId, pkgId);
  revalidatePath('/admin/feedback');
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  return { ok: true };
}

const after = (projectId: string, pkgId: string) => {
  kickOutbox();
  refresh(projectId, pkgId);
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  revalidatePath(`/projects/${projectId}`);
};

/** Decision A: a client approval received by email/phone/in person, recorded and attributed to this administrator. */
export async function recordApprovalAction(projectId: string, pkgId: string, versionId: string, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId, idempotencyKey)) return { message: 'Invalid request.' };
  const values = Object.fromEntries(['channel', 'contact', 'received_at', 'notes'].map((k) => [k, text(formData, k)]));
  if (!['email', 'phone', 'in_person', 'other'].includes(values.channel)) return { message: approvalError('approval_channel_required'), values };
  if (values.contact.length < 2 || values.contact.length > 200) return { message: approvalError('approval_contact_required'), values };
  const when = new Date(values.received_at);
  if (!values.received_at || Number.isNaN(when.getTime())) return { message: 'Enter when the approval was received.', values };
  const supabase = await createClient();
  const { error } = await supabase.rpc('record_artwork_approval', {
    p_artwork_version_id: versionId, p_channel: values.channel as 'email', p_client_contact_name: values.contact,
    p_received_at: when.toISOString(), p_evidence_notes: values.notes.slice(0, 5000), p_idempotency_key: idempotencyKey,
  });
  if (error) return { message: approvalError(error.message), values };
  after(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${pkgId}?done=recorded#approvals`);
}

/** Decisions C and D: Red Cherry's own approval, never a client approval. */
export async function internalApprovalAction(projectId: string, pkgId: string, versionId: string, declarationVersion: string, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, versionId, idempotencyKey)) return { message: 'Invalid request.' };
  if (formData.get('confirm') !== 'yes') return { message: approvalError('approval_not_confirmed') };
  const supabase = await createClient();
  const { error } = await supabase.rpc('approve_internally', {
    p_artwork_version_id: versionId, p_declaration_version: declarationVersion, p_confirmed: true, p_idempotency_key: idempotencyKey,
    p_checklist: readChecklist(formData) ?? undefined,
  });
  if (error) return { message: approvalError(error.message, error.details) };
  after(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${pkgId}?done=internal#approvals`);
}

export async function setLaunchCheckAction(projectId: string, pkgId: string, checkId: string, done: boolean): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId, checkId)) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_launch_check', { p_check_id: checkId, p_done: done });
  if (error) return { message: 'The checklist could not be updated.' };
  refresh(projectId, pkgId);
  return { ok: true };
}

export async function setLaunchStatusAction(projectId: string, pkgId: string, status: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  if (!ids(projectId, pkgId) || !['not_ready', 'ready_for_launch', 'launched'].includes(status)) return { message: 'Invalid request.' };
  const liveUrl = text(formData, 'live_url');
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_launch_status', { p_package_id: pkgId, p_status: status as 'launched', p_live_url: liveUrl || undefined });
  if (error) return { message: approvalError(error.message), values: { live_url: liveUrl } };
  after(projectId, pkgId);
  return { ok: true, message: status === 'launched' ? 'Marked as launched. The client has been emailed.' : status === 'ready_for_launch' ? 'Marked ready for launch.' : 'Marked not ready.' };
}

/** Send approved final files as one batch (one email). The key is fixed per page view, so a retry sends nothing twice. */
export async function publishFinalFilesAction(projectId: string, pkgId: string, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const files = formData.getAll('file').map(String);
  if (!ids(projectId, pkgId, idempotencyKey, ...files)) return { message: 'Invalid request.' };
  if (files.length === 0) return { message: finalFilesError('no_files_selected') };
  const supabase = await createClient();
  const { error } = await supabase.rpc('publish_final_files', {
    p_package_id: pkgId, p_file_ids: files, p_note: text(formData, 'note').slice(0, 2000), p_idempotency_key: idempotencyKey,
  });
  if (error) return { message: finalFilesError(error.message) };
  after(projectId, pkgId);
  redirect(`/admin/projects/${projectId}/proofs/${pkgId}?done=final#final-files`);
}

/** E3a: the client and internal checklists for this proof (blank = the category default). Applied to the next version published. */
export async function setProofChecklistsAction(projectId: string, pkgId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const client = String(formData.get('client') ?? '') || null;
  const internal = String(formData.get('internal') ?? '') || null;
  if (!ids(projectId, pkgId, ...[client, internal].filter((v): v is string => !!v))) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data: chosen } = await supabase.from('approval_checklist_templates').select('id, audience, status').in('id', [client, internal].filter((v): v is string => !!v));
  const okPick = (id: string | null, aud: string) => !id || (chosen ?? []).some((c) => c.id === id && c.audience === aud && c.status === 'published');
  if (!okPick(client, 'client') || !okPick(internal, 'internal')) return { message: 'Choose a published checklist.' };
  const { error } = await supabase.from('proof_packages').update({ client_checklist_template_id: client, internal_checklist_template_id: internal }).eq('id', pkgId).eq('project_id', projectId);
  if (error) return { message: 'The checklists could not be saved.' };
  refresh(projectId, pkgId);
  return { ok: true, message: 'Saved. These checklists apply from the next version you publish.' };
}
