'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { kickOutbox } from '@/lib/notifications/kick';
import { parseUserAgent, type Captured } from '@/lib/diagnostics';
import { readChecklist } from '@/lib/checklists';
import { approvalError, feedbackError } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const diagnosticsSchema = z.object({
  same_device: z.boolean().nullable().optional(),
  device_type: z.enum(['desktop', 'laptop', 'tablet', 'phone', 'other']).nullable().optional(),
  browser: z.string().trim().max(100).nullable().optional(),
  os: z.string().trim().max(100).nullable().optional(),
  viewport_width: z.number().int().min(1).max(20000).nullable().optional(),
  viewport_height: z.number().int().min(1).max(20000).nullable().optional(),
  viewport_captured: z.boolean().optional(),
  steps: z.string().trim().max(4000).nullable().optional(),
});
type DiagnosticsInput = z.infer<typeof diagnosticsSchema>;

/**
 * Labels each value with its source. Device, browser and OS count as "captured from Client Studio" only when the
 * client said the problem was on this device AND the value matches what THIS request's User-Agent says.
 */
function withSources(d: DiagnosticsInput, captured: Captured) {
  const fromStudio = (k: 'device_type' | 'browser' | 'os') => d.same_device === true && !!d[k] && d[k] === captured[k];
  const sources: Record<string, 'studio' | 'client'> = {};
  for (const k of ['device_type', 'browser', 'os'] as const) if (d[k]) sources[k] = fromStudio(k) ? 'studio' : 'client';
  if (d.viewport_width && d.viewport_height) sources.viewport = d.same_device === true && d.viewport_captured ? 'studio' : 'client';
  const { viewport_captured: _ignored, ...rest } = d;
  void _ignored;
  return { ...rest, sources };
}

const feedbackSchema = z.object({
  kind: z.enum(['comment', 'change_request']),
  body: z.string().max(20000),
  items: z.array(z.object({
    page_id: uuid.optional(),
    page_url: z.string().max(2000).optional(),
    general: z.boolean().optional(),
    description: z.string().trim().min(1, 'Describe the change for every page item.').max(10000),
    diagnostics: diagnosticsSchema.optional(),
  })).max(50),
  files: z.array(z.object({ file_id: uuid, kind: z.enum(['annotated_pdf', 'supporting']), item_index: z.number().int().min(1).max(50).optional() })).max(30),
  idempotencyKey: uuid,
});
export type FeedbackInput = z.input<typeof feedbackSchema>;

const refresh = (projectId: string, pkgId: string) => {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  revalidatePath(`/admin/projects/${projectId}/proofs/${pkgId}`);
};

/** Client feedback on the exact version shown. Idempotent: the key is fixed until the submission succeeds. */
export async function submitFeedbackAction(projectId: string, pkgId: string, versionId: string, input: FeedbackInput): Promise<ActionState> {
  const user = await requireUser();
  if (user.isAdmin) return { message: 'Feedback is given by the client. Use internal notes for Red Cherry comments.' };
  if (![projectId, pkgId, versionId].every((v) => uuid.safeParse(v).success)) return { message: 'Invalid request.' };
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success) return { message: parsed.error.issues[0].message.startsWith('Describe') ? parsed.error.issues[0].message : 'Please check your feedback and try again.' };
  const v = parsed.data;
  const captured = parseUserAgent((await headers()).get('user-agent'));
  const items = v.items.map((i) => (i.diagnostics ? { ...i, diagnostics: withSources(i.diagnostics, captured) } : i));
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_artwork_feedback', {
    p_version_id: versionId, p_kind: v.kind, p_body: v.body, p_items: items as never, p_files: v.files, p_idempotency_key: v.idempotencyKey,
  });
  if (error) return { message: feedbackError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  return { ok: true, message: v.kind === 'change_request' ? 'Thanks — your change request has been sent to Red Cherry.' : 'Thanks — your comment has been sent to Red Cherry.' };
}

export async function addAmendmentAction(projectId: string, pkgId: string, feedbackId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser();
  if (![projectId, pkgId, feedbackId].every((v) => uuid.safeParse(v).success)) return { message: 'Invalid request.' };
  const body = String(formData.get('body') ?? '').trim();
  if (!body) return { message: 'Write your addition.' };
  if (body.length > 20000) return { message: 'Please keep it under 20,000 characters.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('add_feedback_amendment', { p_feedback_id: feedbackId, p_body: body });
  if (error) return { message: feedbackError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  return { ok: true, message: 'Added. Red Cherry has been told.' };
}

/** Reveals the staging login to an authorised project member. Each reveal is audited in the database. */
export async function revealStagingAction(pkgId: string): Promise<{ username?: string; password?: string; message?: string }> {
  await requireUser();
  if (!uuid.safeParse(pkgId).success) return { message: 'Invalid request.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('reveal_staging_credentials', { p_package_id: pkgId });
  const row = (data as Array<{ username: string; password: string }> | null)?.[0];
  if (error || !row) return { message: 'The staging login is not available.' };
  return { username: row.username, password: row.password };
}

/** Formal client approval of the exact version shown. The confirmation box must be ticked; retries are idempotent. */
export async function approveAction(projectId: string, pkgId: string, versionId: string, declarationVersion: string, idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (user.isAdmin) return { message: approvalError('approval_not_authorised') };
  if (![projectId, pkgId, versionId, idempotencyKey].every((v) => uuid.safeParse(v).success) || declarationVersion.length > 50) return { message: 'Invalid request.' };
  if (formData.get('confirm') !== 'yes') return { message: approvalError('approval_not_confirmed') };
  const supabase = await createClient();
  const { error } = await supabase.rpc('approve_artwork', {
    p_artwork_version_id: versionId, p_declaration_version: declarationVersion, p_confirmed: true, p_idempotency_key: idempotencyKey,
    p_checklist: readChecklist(formData) ?? undefined,
  });
  if (error) return { message: approvalError(error.message, error.details) };
  kickOutbox();
  refresh(projectId, pkgId);
  redirect(`/projects/${projectId}/proofs/${pkgId}?approved=1#approval`);
}

/** The client corrects or adds device details for a website feedback item. The database labels changed values as client-supplied. */
export async function correctDiagnosticsAction(projectId: string, pkgId: string, itemId: string, input: DiagnosticsInput): Promise<ActionState> {
  const user = await requireUser();
  if (user.isAdmin) return { message: 'Device details are supplied by the client.' };
  if (![projectId, pkgId, itemId].every((x) => uuid.safeParse(x).success)) return { message: 'Invalid request.' };
  const parsed = diagnosticsSchema.safeParse(input);
  if (!parsed.success) return { message: 'Please check the details and try again.' };
  const { viewport_captured: _ignored, ...d } = parsed.data;
  void _ignored;
  const supabase = await createClient();
  const { error } = await supabase.rpc('correct_feedback_diagnostics', { p_item_id: itemId, p_diagnostics: d as never });
  if (error) return { message: error.message === 'diagnostics_empty' ? 'Add at least one detail.' : feedbackError(error.message) };
  kickOutbox();
  refresh(projectId, pkgId);
  return { ok: true };
}
