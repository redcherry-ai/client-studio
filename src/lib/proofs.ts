import 'server-only';
import { checklistError, type ChecklistResponse } from '@/lib/checklists';
import type { DeviceType, Source } from '@/lib/diagnostics';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const PROOF_STATUS_LABELS = {
  draft: 'Draft (not visible to the client)',
  awaiting_client_review: 'Awaiting client review',
  changes_requested: 'Changes requested',
  direction_selected: 'Direction selected',
  approved: 'Approved',
  archived: 'Archived',
} as const;

export const REVIEW_STATUS_LABELS = {
  not_published: 'Not published', awaiting_review: 'Awaiting client review', changes_requested: 'Changes requested', approved: 'Approved',
} as const;

export const FILE_ROLE_LABELS = { artwork: 'Artwork', screenshot: 'Screenshot', supporting_pdf: 'Supporting PDF' } as const;

export type VersionFile = {
  file_id: string; file_role: keyof typeof FILE_ROLE_LABELS; sort_order: number; original_filename: string | null; size_bytes: number | null; sha256: string | null;
  file: { original_filename: string; size_bytes: number; status: string; scan_status: string } | null;
};
export type Version = {
  id: string; version_number: number | null; status: string; review_status: keyof typeof REVIEW_STATUS_LABELS; notes: string | null; change_summary: string | null;
  requested_review_date: string | null; preview_url: string | null; deployment_ref: string | null; source_revision: string | null;
  published_at: string | null; created_at: string; files: VersionFile[];
  client_checklist_version_id: string | null; internal_checklist_version_id: string | null;
  publisher: { full_name: string | null; email: string } | null;
};
export type ProofPackage = {
  id: string; project_id: string; organisation_id: string; title: string; description: string | null; status: keyof typeof PROOF_STATUS_LABELS;
  proof_type: 'artwork' | 'website_preview' | 'concept_selection'; website_name: string | null; staging_origin: string | null; staging_credential_secret_id?: string | null;
  client_checklist_template_id?: string | null; internal_checklist_template_id?: string | null;
  developed_from?: { label: string; title: string; proof_package_id: string } | null;
  launch_status?: 'not_ready' | 'ready_for_launch' | 'launched'; live_url?: string | null;
  current_version_id: string | null; created_at: string; updated_at: string; versions: Version[];
};

const VERSION_COLUMNS = 'id, version_number, status, client_checklist_version_id, internal_checklist_version_id, review_status, notes, change_summary, requested_review_date, preview_url, deployment_ref, source_revision, published_at, created_at, publisher:profiles!artwork_versions_published_by_fkey(full_name, email), files:artwork_version_files(file_id, file_role, sort_order, original_filename, size_bytes, sha256, file:project_files(original_filename, size_bytes, status, scan_status))';

function sortVersions(p: ProofPackage): ProofPackage {
  p.versions = [...(p.versions ?? [])].sort((a, b) => (b.version_number ?? 1e9) - (a.version_number ?? 1e9));
  for (const v of p.versions) v.files = [...(v.files ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  return p;
}

/** Packages of a project, loaded AS THE CURRENT USER (clients never see drafts — RLS). */
export async function loadPackages(supabase: Supabase, projectId: string): Promise<ProofPackage[]> {
  const { data } = await supabase.from('proof_packages')
    .select(`id, project_id, organisation_id, title, description, status, proof_type, website_name, staging_origin, current_version_id, created_at, updated_at, versions:artwork_versions!artwork_versions_package_org_fk(${VERSION_COLUMNS})`)
    .eq('project_id', projectId).order('created_at');
  return ((data ?? []) as unknown as ProofPackage[]).map(sortVersions);
}

export async function loadPackage(supabase: Supabase, packageId: string): Promise<ProofPackage | null> {
  if (!/^[0-9a-f-]{36}$/i.test(packageId)) return null;
  const { data } = await supabase.from('proof_packages')
    .select(`id, project_id, organisation_id, title, description, status, proof_type, website_name, staging_origin, staging_credential_secret_id, launch_status, live_url, current_version_id, client_checklist_template_id, internal_checklist_template_id, developed_from:design_concepts!proof_packages_developed_from_fk(label, title, proof_package_id), created_at, updated_at, versions:artwork_versions!artwork_versions_package_org_fk(${VERSION_COLUMNS})`)
    .eq('id', packageId).maybeSingle();
  return data ? sortVersions(data as unknown as ProofPackage) : null;
}

export const draftOf = (p: ProofPackage) => p.versions.find((v) => v.status === 'draft') ?? null;
export const currentOf = (p: ProofPackage) => p.versions.find((v) => v.id === p.current_version_id) ?? null;
export const nextNumber = (p: ProofPackage) => Math.max(0, ...p.versions.map((v) => v.version_number ?? 0)) + 1;

/** Friendly text for the publishing functions' error codes. */
export function publishError(code: string | undefined): string {
  switch (code) {
    case 'files_not_ready': return 'Every file must finish its security check before publishing. Refresh in a moment and try again.';
    case 'no_artwork_files': return 'Add at least one artwork file before publishing.';
    case 'preview_url_and_deployment_required': return 'Add the preview URL and the deployment / release reference before publishing.';
    case 'version_not_draft': return 'This version has already been published.';
    case 'project_closed': return 'This project is closed. Reopen it to add proofs.';
    case 'package_archived': return 'This proof is archived.';
    case 'unsafe_preview_url': return 'Use a secure https:// address on a public host name (no IP addresses, localhost, or passwords in the link).';
    case 'preview_url_outside_staging_site': return 'The preview URL must be on the staging site recorded for this website.';
    case 'website_fields_on_artwork': return 'Preview URLs belong on website previews only.';
    case 'file_not_available': return 'That file was rejected by the security check.';
    case 'not_a_proof_file': case 'file_not_in_project': return 'That file cannot be added to this proof.';
    case 'invalid_file_role': return 'Screenshots can only be added to website previews.';
    case 'published_artwork_is_immutable': return 'Published versions cannot be changed. Start a new version instead.';
    case 'not_authorised': return 'Only Red Cherry administrators can do this.';
    default: return 'Something went wrong. Please try again.';
  }
}

export const FEEDBACK_STATUS_LABELS = {
  submitted: 'Submitted', acknowledged: 'Acknowledged', in_progress: 'In progress', resolved: 'Resolved', superseded: 'Superseded by a newer version',
} as const;

export type FeedbackFile = {
  file_id: string; kind: 'annotated_pdf' | 'supporting'; feedback_item_id: string | null;
  file: { original_filename: string; size_bytes: number; status: string } | null;
};
/** Device and browser details for a website feedback item, newest first (corrections never overwrite). */
export type Diagnostics = {
  id: string; same_device: boolean | null; device_type: DeviceType | null; browser: string | null; os: string | null;
  viewport_width: number | null; viewport_height: number | null; steps: string | null; sources: Partial<Record<'device_type' | 'browser' | 'os' | 'viewport', Source>>;
  created_at: string; supersedes_id: string | null; recorder: { full_name: string | null; email: string } | null;
};

export type Feedback = {
  id: string; artwork_version_id: string; author_id: string; kind: 'comment' | 'change_request'; body: string | null; status: keyof typeof FEEDBACK_STATUS_LABELS;
  created_at: string; author: { full_name: string | null; email: string } | null;
  items: Array<{ id: string; description: string; page_url: string | null; is_general: boolean; status: keyof typeof FEEDBACK_STATUS_LABELS; sort_order: number; page: { title: string; path: string } | null; diagnostics: Diagnostics[] }>;
  files: FeedbackFile[];
  amendments: Array<{ id: string; body: string; created_at: string }>;
};

/** All feedback on a package, as the current user (RLS: project members and Red Cherry only). */
export async function loadFeedback(supabase: Supabase, packageId: string): Promise<Feedback[]> {
  const { data } = await supabase.from('artwork_feedback')
    .select('id, artwork_version_id, author_id, kind, body, status, created_at, author:profiles!artwork_feedback_author_id_fkey(full_name, email), items:artwork_feedback_items(id, description, page_url, is_general, status, sort_order, page:website_pages(title, path), diagnostics:feedback_item_diagnostics(id, same_device, device_type, browser, os, viewport_width, viewport_height, steps, sources, created_at, supersedes_id, recorder:profiles!feedback_item_diagnostics_recorded_by_fkey(full_name, email))), files:artwork_feedback_files(file_id, kind, feedback_item_id, file:project_files(original_filename, size_bytes, status)), amendments:artwork_feedback_amendments(id, body, created_at)')
    .eq('proof_package_id', packageId).order('created_at', { ascending: false });
  return ((data ?? []) as unknown as Feedback[]).map((f) => ({
    ...f,
    items: [...(f.items ?? [])].sort((a, b) => a.sort_order - b.sort_order)
      .map((i) => ({ ...i, diagnostics: [...(i.diagnostics ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) })),
    amendments: [...(f.amendments ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
  }));
}

export function feedbackError(code: string | undefined): string {
  switch (code) {
    case 'version_superseded': return 'A newer version has been published. Please review the latest version.';
    case 'version_approved': return 'This version has already been approved, so it can no longer take feedback.';
    case 'feedback_empty': return 'Write your feedback, add a page item or attach a file.';
    case 'feedback_too_long': return 'Please keep feedback under 20,000 characters.';
    case 'item_description_required': return 'Describe the change for every page item.';
    case 'invalid_page': return 'That page is no longer on the list. Please choose another.';
    case 'invalid_page_url': return 'Page links must be on the preview site (https).';
    case 'annotated_pdf_must_be_pdf': return 'Annotated proofs must be PDF files.';
    case 'invalid_feedback_file': return 'One of the attached files can no longer be used. Remove it and try again.';
    case 'project_closed': return 'This project is closed.';
    case 'feedback_closed': return 'This feedback has been resolved, so it can no longer be added to.';
    case 'not_authorised': return 'You do not have permission to do this.';
    default: return 'Your feedback could not be sent. Please try again.';
  }
}

export type Approval = {
  id: string; artwork_version_id: string; approval_type: 'client' | 'internal' | 'client_recorded'; version_number: number;
  approved_at: string; channel: string; client_contact_name: string | null; received_at: string | null; evidence_notes: string | null;
  declaration_text: string; website_preview_url: string | null; website_deployment_ref: string | null;
  approver: { full_name: string | null; email: string } | null; recorder: { full_name: string | null; email: string } | null;
  files: Array<{ file_id: string; original_filename: string; size_bytes: number | null; sha256: string | null }>;
  checklist: Array<{ responses: ChecklistResponse[]; version: { name: string; version_number: number } | null }>;
};

export async function loadApprovals(supabase: Supabase, packageId: string): Promise<Approval[]> {
  const { data } = await supabase.from('artwork_approvals')
    .select('id, artwork_version_id, approval_type, version_number, approved_at, channel, client_contact_name, received_at, evidence_notes, declaration_text, website_preview_url, website_deployment_ref, approver:profiles!artwork_approvals_approver_id_fkey(full_name, email), recorder:profiles!artwork_approvals_recorded_by_fkey(full_name, email), files:artwork_approval_files(file_id, original_filename, size_bytes, sha256), checklist:approval_checklist_responses(responses, version:approval_checklist_versions(name, version_number))')
    .eq('proof_package_id', packageId).order('approved_at', { ascending: false });
  return (data ?? []) as unknown as Approval[];
}

/** The current declaration wording for an approval kind. */
export async function loadDeclaration(supabase: Supabase, kind: 'client' | 'internal' | 'website_client' | 'website_internal') {
  const { data } = await supabase.from('approval_declarations').select('version, body').eq('kind', kind).eq('is_current', true).maybeSingle();
  return data as { version: string; body: string } | null;
}

export const CHANNEL_LABELS: Record<string, string> = { email: 'Email', phone: 'Phone call', in_person: 'In person', other: 'Other', portal: 'Portal' };

export function approvalError(code: string | undefined, detail?: string | null): string {
  const checklist = checklistError(code, detail);
  if (checklist) return checklist;
  switch (code) {
    case 'approval_blocked_by_change_request': return 'There is an open change request on this version. Red Cherry needs to resolve it (or publish a new version) before it can be approved.';
    case 'approval_version_not_current': return 'A newer version has been published. Please review and approve the latest version.';
    case 'approval_not_confirmed': return 'Please tick the confirmation box first.';
    case 'approval_declaration_outdated': return 'The approval wording has changed. Please reload the page and read it again.';
    case 'approval_not_authorised': return 'You are not authorised to approve this.';
    case 'approval_file_not_released': return 'A file is still being security-checked. Please try again shortly.';
    case 'approval_project_closed': return 'This project is closed.';
    case 'approval_channel_required': return 'Say how the approval came in.';
    case 'approval_contact_required': return 'Say who gave the approval.';
    case 'approval_received_at_invalid': return 'The date received cannot be in the future.';
    case 'approval_received_before_publication': return 'The approval cannot have been received before this version was published.';
    case 'website_not_approved': return 'The website must be approved first.';
    case 'launch_checklist_incomplete': return 'Tick every launch checklist item first.';
    case 'not_ready_for_launch': return 'Mark the website ready for launch first.';
    case 'unsafe_live_url': return 'Enter the live address starting with https://';
    case 'already_launched': return 'The website has already been launched.';
    default: return 'That could not be done. Please try again.';
  }
}

export type FinalFile = { file_id: string; batch_id: string; note: string | null; published_at: string; file: { original_filename: string; size_bytes: number } | null };

export async function loadFinalFiles(supabase: Supabase, packageId: string): Promise<FinalFile[]> {
  const { data } = await supabase.from('package_final_files')
    .select('file_id, batch_id, note, published_at, file:project_files(original_filename, size_bytes)')
    .eq('proof_package_id', packageId).order('published_at', { ascending: false });
  return (data ?? []) as unknown as FinalFile[];
}

export function finalFilesError(code: string | undefined): string {
  switch (code) {
    case 'proof_not_approved': return 'Final files can be sent once the proof is approved.';
    case 'no_files_selected': return 'Choose at least one file to send.';
    case 'invalid_final_file': return 'One of those files can’t be sent (not a final deliverable for this project, not yet security-checked, or already sent).';
    case 'project_closed': return 'This project is closed.';
    default: return 'The files could not be sent. Please try again.';
  }
}

export type FilePreview = { status: 'pending' | 'processing' | 'ready' | 'failed' | 'unsupported'; page_count: number | null; pages: number[] };

/** PDF page previews for the given files, as visible to the caller (RLS follows the file). */
export async function loadPreviews(supabase: Supabase, fileIds: string[]): Promise<Map<string, FilePreview>> {
  const map = new Map<string, FilePreview>();
  if (fileIds.length === 0) return map;
  const [{ data: prev }, { data: pages }] = await Promise.all([
    supabase.from('file_previews').select('file_id, status, page_count').in('file_id', fileIds),
    supabase.from('file_preview_pages').select('file_id, page_number').in('file_id', fileIds).order('page_number'),
  ]);
  for (const p of prev ?? []) map.set(p.file_id, { status: p.status as FilePreview['status'], page_count: p.page_count, pages: [] });
  for (const p of pages ?? []) map.get(p.file_id)?.pages.push(p.page_number);
  return map;
}
