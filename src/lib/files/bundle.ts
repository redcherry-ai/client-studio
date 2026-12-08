/**
 * Bulk downloads (E4e). The server checks every file one by one, as the user
 * (RLS) plus the release rules, and hands back short-lived signed links. The
 * browser fetches them and builds the ZIP itself, so no file bytes pass
 * through, or are stored by, the portal. Very large selections are split into
 * several ZIPs; anything bigger than the browser limit needs the background
 * worker (decision F6), which is not deployed yet.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** Each ZIP built in the browser stays under this, so phones cope. */
export const BUNDLE_PART_BYTES = 500 * 1024 * 1024;
export const BUNDLE_PART_FILES = 200;
/** One request covers at most this much; more needs the background worker. */
export const BUNDLE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const BUNDLE_MAX_FILES = 500;
/** Links live long enough to fetch a full part. */
export const BUNDLE_URL_TTL_SECONDS = 600;

export type BundleCandidate = {
  id: string; project_id: string | null; bucket: string; object_path: string; original_filename: string;
  size_bytes: number; sha256: string | null; category: string; status: string; scan_status: string; client_visible: boolean;
};
export type BundleEntry = { id: string; name: string; size: number; sha256: string | null; category: string };
export type Excluded = { id: string; reason: 'not_found' | 'not_released' | 'internal' };
export type BundlePlan = { parts: BundleEntry[][]; excluded: Excluded[]; total_bytes: number; too_large: boolean };

/** Same name twice in one ZIP → "name (2).ext". Path separators and control characters are removed. */
export function safeZipNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw) => {
    const clean = raw.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 200) || 'file';
    const key = clean.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return clean;
    const dot = clean.lastIndexOf('.');
    return dot > 0 ? `${clean.slice(0, dot)} (${n})${clean.slice(dot)}` : `${clean} (${n})`;
  });
}

/**
 * Decide, file by file, what goes in. Clients never get Red Cherry working
 * files or anything not shared with them, even if the database would let a
 * row through; only scanned, released files are included.
 */
export function planBundle(requested: string[], rows: BundleCandidate[], opts: { admin: boolean; projectId: string }): BundlePlan {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const excluded: Excluded[] = [];
  const chosen: BundleCandidate[] = [];
  for (const id of [...new Set(requested)]) {
    const r = byId.get(id);
    if (!r || r.project_id !== opts.projectId) { excluded.push({ id, reason: 'not_found' }); continue; }
    if (!opts.admin && (r.category === 'working_file' || !r.client_visible)) { excluded.push({ id, reason: 'internal' }); continue; }
    if (r.status !== 'available' || r.scan_status !== 'clean' || r.bucket !== 'project-files') { excluded.push({ id, reason: 'not_released' }); continue; }
    chosen.push(r);
  }
  const names = safeZipNames(chosen.map((r) => r.original_filename));
  const entries = chosen.map((r, i) => ({ id: r.id, name: names[i], size: r.size_bytes, sha256: r.sha256, category: r.category }));
  const total = entries.reduce((s, e) => s + e.size, 0);
  const parts: BundleEntry[][] = [];
  let cur: BundleEntry[] = []; let curBytes = 0;
  for (const e of entries) {
    if (cur.length && (curBytes + e.size > BUNDLE_PART_BYTES || cur.length >= BUNDLE_PART_FILES)) { parts.push(cur); cur = []; curBytes = 0; }
    cur.push(e); curBytes += e.size;
  }
  if (cur.length) parts.push(cur);
  return { parts, excluded, total_bytes: total, too_large: total > BUNDLE_MAX_BYTES || entries.length > BUNDLE_MAX_FILES };
}

export function manifestText(o: { project: string; part: number; parts: number; entries: BundleEntry[]; createdAt: string }): string {
  const lines = [
    `Red Cherry Client Studio — file bundle`,
    `Project: ${o.project}`,
    `Part ${o.part} of ${o.parts} · prepared ${o.createdAt}`,
    '',
    'File\tBytes\tSHA-256',
    ...o.entries.map((e) => `${e.name}\t${e.size}\t${e.sha256 ?? 'not recorded'}`),
    '',
    'Each file was checked for access and for viruses before this bundle was prepared.',
  ];
  return lines.join('\n') + '\n';
}

export async function authoriseBundle(userClient: SupabaseClient, adminClient: SupabaseClient, projectId: string, fileIds: string[], admin: boolean) {
  const ids = [...new Set(fileIds)].filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, BUNDLE_MAX_FILES + 1);
  // Looked up AS THE USER: RLS decides what exists for them.
  const { data } = await userClient.from('project_files')
    .select('id, project_id, bucket, object_path, original_filename, size_bytes, sha256, category, status, scan_status, client_visible')
    .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
  const plan = planBundle(ids, (data ?? []) as BundleCandidate[], { admin, projectId });
  if (plan.too_large) return { plan, links: null };
  const rows = new Map((data ?? []).map((r) => [r.id as string, r as BundleCandidate]));
  const links: Record<string, string> = {};
  for (const part of plan.parts) for (const e of part) {
    const r = rows.get(e.id)!;
    const { data: signed, error } = await adminClient.storage.from('project-files').createSignedUrl(r.object_path, BUNDLE_URL_TTL_SECONDS);
    if (error || !signed) throw new Error('signing_failed');
    links[e.id] = signed.signedUrl;
    await userClient.rpc('record_file_download', { p_file_id: e.id });
  }
  return { plan, links };
}
