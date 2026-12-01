import type { SupabaseClient } from '@supabase/supabase-js';

export type DownloadDecision =
  | { ok: true; url: string; filename: string }
  | { ok: false; reason: 'not_found' | 'not_released' };

/** Signed download links live for 60 seconds. */
export const DOWNLOAD_URL_TTL_SECONDS = 60;

/**
 * Safe download authorisation.
 *
 * 1. Look the file up AS THE USER (`userClient`): Row Level Security decides
 *    whether this person may see it at all. Tampered ids, other clients'
 *    files, internal-only files → not found (no information leak).
 * 2. Only files that passed the malware scan (`available` + `clean`) in the
 *    released bucket can be downloaded — uploaders cannot fetch their own
 *    unscanned uploads back out of quarantine.
 * 3. Only then does the privileged client sign a short-lived URL, with
 *    `download` set so the browser saves the file (Content-Disposition:
 *    attachment) instead of rendering SVG/PDF/HTML-like content.
 */
export async function authoriseDownload(
  userClient: SupabaseClient,
  adminClient: SupabaseClient,
  fileId: string,
): Promise<DownloadDecision> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return { ok: false, reason: 'not_found' };

  const { data: file } = await userClient
    .from('project_files')
    .select('id, bucket, object_path, original_filename, status, scan_status')
    .eq('id', fileId)
    .maybeSingle();
  if (!file) return { ok: false, reason: 'not_found' };
  if (file.status !== 'available' || file.scan_status !== 'clean' || file.bucket !== 'project-files') {
    return { ok: false, reason: 'not_released' };
  }

  const { data, error } = await adminClient.storage
    .from('project-files')
    .createSignedUrl(file.object_path, DOWNLOAD_URL_TTL_SECONDS, { download: file.original_filename });
  if (error || !data) return { ok: false, reason: 'not_found' };
  return { ok: true, url: data.signedUrl, filename: file.original_filename };
}
