import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const SECTIONS = [
  { key: 'logo', label: 'Logo library', hint: 'Primary and secondary logos, icon marks, monochrome, print and digital formats.' },
  { key: 'guideline', label: 'Brand guidelines', hint: 'Brand manuals, logo usage rules, design specifications and style guides.' },
  { key: 'imagery', label: 'Photography & imagery', hint: 'Approved photos, product images, illustrations, textures and patterns.' },
  { key: 'approved_creative', label: 'Approved creative', hint: 'Previously approved artwork, collateral, packaging and social graphics.' },
  { key: 'font', label: 'Font files', hint: 'Only fonts your licence allows you to share.' },
  { key: 'other', label: 'Other assets', hint: '' },
] as const;
export type SectionKey = (typeof SECTIONS)[number]['key'];

export const MESSAGE_KINDS = {
  tagline: 'Taglines', description: 'Approved descriptions', tone: 'Tone of voice', key_message: 'Key messages',
  preferred_language: 'Preferred language', avoid_terms: 'Terms to avoid',
} as const;

export type BrandAssetVersion = { id: string; version_number: number; note: string | null; created_at: string; file: { id: string; original_filename: string; size_bytes: number; status: string } | null };
export type BrandAsset = {
  id: string; section: SectionKey; title: string; variant: string | null; usage: string | null; description: string | null;
  status: 'pending_verification' | 'approved' | 'archived'; current_version_id: string | null; updated_at: string;
  versions: BrandAssetVersion[];
};
export type BrandProfile = { id: string; name: string; description: string | null; is_default: boolean; restricted: boolean; clients_can_edit: boolean; organisation_id: string };

/** The Brand Hub of one organisation, loaded AS THE CURRENT USER (RLS decides what they may see). */
export async function loadBrandHub(supabase: Supabase, organisationId: string, profileId?: string) {
  const { data: profiles } = await supabase.from('brand_profiles')
    .select('id, name, description, is_default, restricted, clients_can_edit, organisation_id')
    .eq('organisation_id', organisationId).is('archived_at', null).order('is_default', { ascending: false }).order('name');
  const list = (profiles ?? []) as BrandProfile[];
  const profile = list.find((p) => p.id === profileId) ?? list[0] ?? null;
  if (!profile) return { profiles: list, profile: null, assets: [], colours: [], typography: [], messaging: [] };
  const [assets, colours, typography, messaging] = await Promise.all([
    supabase.from('brand_assets')
      .select('id, section, title, variant, usage, description, status, current_version_id, updated_at, versions:brand_asset_versions!brand_asset_versions_asset_id_organisation_id_fkey(id, version_number, note, created_at, file:project_files(id, original_filename, size_bytes, status))')
      .eq('brand_profile_id', profile.id).order('section').order('title'),
    supabase.from('brand_colours').select('id, name, hex, rgb, cmyk, pantone, role, usage_notes').eq('brand_profile_id', profile.id).order('role').order('sort_order').order('created_at'),
    supabase.from('brand_typography').select('id, role, family, weights, usage_notes, source_url').eq('brand_profile_id', profile.id).order('role').order('created_at'),
    supabase.from('brand_messaging').select('id, kind, body').eq('brand_profile_id', profile.id).order('kind').order('created_at'),
  ]);
  return {
    profiles: list, profile,
    assets: ((assets.data ?? []) as unknown as BrandAsset[]).map((a) => ({ ...a, versions: [...(a.versions ?? [])].sort((x, y) => y.version_number - x.version_number) })),
    colours: colours.data ?? [], typography: typography.data ?? [], messaging: messaging.data ?? [],
  };
}
export type BrandHub = Awaited<ReturnType<typeof loadBrandHub>>;

export const currentVersion = (a: BrandAsset) => a.versions.find((v) => v.id === a.current_version_id) ?? a.versions[0] ?? null;

/** Brand references on a job request or project (exact pinned versions). */
export async function loadBrandReferences(supabase: Supabase, target: { jobRequestId?: string | null; projectId?: string | null }) {
  let q = supabase.from('project_brand_asset_references')
    .select('id, job_request_id, project_id, created_at, version:brand_asset_versions!project_brand_asset_reference_asset_version_id_organisatio_fkey(id, version_number, asset:brand_assets!brand_asset_versions_asset_id_organisation_id_fkey(id, title, section, current_version_id), file:project_files(id, original_filename, size_bytes, status))');
  const ors = [target.jobRequestId ? `job_request_id.eq.${target.jobRequestId}` : '', target.projectId ? `project_id.eq.${target.projectId}` : ''].filter(Boolean);
  if (ors.length === 0) return [];
  q = q.or(ors.join(','));
  const { data } = await q.order('created_at');
  return (data ?? []) as unknown as Array<{ id: string; job_request_id: string | null; project_id: string | null; version: { id: string; version_number: number; asset: { id: string; title: string; section: string; current_version_id: string } | null; file: { id: string; original_filename: string; size_bytes: number; status: string } | null } | null }>;
}

export function brandError(code: string | undefined): string {
  switch (code) {
    case 'not_authorised': return 'You do not have permission to change this Brand Hub.';
    case 'invalid_brand_file': return 'That file cannot be used here. Please upload it again.';
    case 'asset_archived': return 'This asset is archived.';
    case 'file_in_use': return 'This file is still used by the Brand Hub or an approval record, so it cannot be deleted.';
    default: return 'That could not be saved. Please try again.';
  }
}

/** Assets this user may attach (approved or awaiting check, not archived), across the brands they can see. */
export async function loadBrandPickerOptions(supabase: Supabase, organisationId: string) {
  const { data } = await supabase.from('brand_assets')
    .select('id, title, section, status, current_version_id, profile:brand_profiles!inner(name, is_default), versions:brand_asset_versions!brand_asset_versions_asset_id_organisation_id_fkey(id, version_number)')
    .eq('organisation_id', organisationId).neq('status', 'archived').not('current_version_id', 'is', null).order('section').order('title');
  const label = (s: string) => SECTIONS.find((x) => x.key === s)?.label ?? s;
  return (data ?? []).map((a) => {
    const v = (a.versions ?? []).find((x) => x.id === a.current_version_id);
    const brand = (a.profile as unknown as { name: string; is_default: boolean });
    return { id: a.id, pending: a.status === 'pending_verification', label: `${label(a.section)} · ${a.title}${v ? ` (v${v.version_number})` : ''}${brand && !brand.is_default ? ` · ${brand.name}` : ''}` };
  });
}
