import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const PROOF_STATUS_LABELS = {
  draft: 'Draft (not visible to the client)',
  awaiting_client_review: 'Awaiting client review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
  archived: 'Archived',
} as const;

export const REVIEW_STATUS_LABELS = {
  not_published: 'Not published', awaiting_review: 'Awaiting review', changes_requested: 'Changes requested', approved: 'Approved',
} as const;

export const FILE_ROLE_LABELS = { artwork: 'Artwork', screenshot: 'Screenshot', supporting_pdf: 'Supporting PDF' } as const;

export type VersionFile = {
  file_id: string; file_role: keyof typeof FILE_ROLE_LABELS; sort_order: number; original_filename: string | null; size_bytes: number | null; sha256: string | null;
  file: { original_filename: string; size_bytes: number; status: string; scan_status: string } | null;
};
export type Version = {
  id: string; version_number: number | null; status: string; review_status: keyof typeof REVIEW_STATUS_LABELS; notes: string | null;
  requested_review_date: string | null; preview_url: string | null; deployment_ref: string | null; source_revision: string | null;
  published_at: string | null; created_at: string; files: VersionFile[];
  publisher: { full_name: string | null; email: string } | null;
};
export type ProofPackage = {
  id: string; project_id: string; organisation_id: string; title: string; description: string | null; status: keyof typeof PROOF_STATUS_LABELS;
  proof_type: 'artwork' | 'website_preview'; website_name: string | null; staging_origin: string | null; staging_credential_secret_id?: string | null;
  current_version_id: string | null; created_at: string; updated_at: string; versions: Version[];
};

const VERSION_COLUMNS = 'id, version_number, status, review_status, notes, requested_review_date, preview_url, deployment_ref, source_revision, published_at, created_at, publisher:profiles!artwork_versions_published_by_fkey(full_name, email), files:artwork_version_files(file_id, file_role, sort_order, original_filename, size_bytes, sha256, file:project_files(original_filename, size_bytes, status, scan_status))';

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
    .select(`id, project_id, organisation_id, title, description, status, proof_type, website_name, staging_origin, staging_credential_secret_id, current_version_id, created_at, updated_at, versions:artwork_versions!artwork_versions_package_org_fk(${VERSION_COLUMNS})`)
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
