import type { SupabaseClient } from '@supabase/supabase-js';

export type DownloadDecision =
  | { ok: true; url: string; filename: string }
  | { ok: false; reason: 'not_found' | 'not_released' | 'not_previewable' };

/** Signed download links live for 60 seconds. */
export const DOWNLOAD_URL_TTL_SECONDS = 60;
/** Preview links live a little longer so a page of thumbnails can load. */
export const PREVIEW_URL_TTL_SECONDS = 300;

const PREVIEWABLE = /\.(jpe?g|png|webp)$/i;

type FileRow = { id: string; bucket: string; object_path: string; original_filename: string; status: string; scan_status: string };

async function releasedFile(userClient: SupabaseClient, fileId: string): Promise<FileRow | DownloadDecision> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return { ok: false, reason: 'not_found' };
  // Looked up AS THE USER: Row Level Security decides visibility (organisation,
  // project access, file visibility). Tampered ids → not found.
  const { data: file } = await userClient
    .from('project_files')
    .select('id, bucket, object_path, original_filename, status, scan_status')
    .eq('id', fileId)
    .maybeSingle();
  if (!file) return { ok: false, reason: 'not_found' };
  if (file.status !== 'available' || file.scan_status !== 'clean' || file.bucket !== 'project-files') {
    return { ok: false, reason: 'not_released' };
  }
  return file as FileRow;
}

/**
 * Safe download authorisation: RLS lookup as the user → only scanned, released
 * files → 60-second signed URL with Content-Disposition: attachment, so SVG,
 * PDF and Office files are saved rather than rendered. The download is audited.
 */
export async function authoriseDownload(userClient: SupabaseClient, adminClient: SupabaseClient, fileId: string): Promise<DownloadDecision> {
  const file = await releasedFile(userClient, fileId);
  if ('ok' in file) return file;
  const { data, error } = await adminClient.storage
    .from('project-files')
    .createSignedUrl(file.object_path, DOWNLOAD_URL_TTL_SECONDS, { download: file.original_filename });
  if (error || !data) return { ok: false, reason: 'not_found' };
  await userClient.rpc('record_file_download', { p_file_id: file.id });
  return { ok: true, url: data.signedUrl, filename: file.original_filename };
}

/**
 * Safe image preview: only released JPG/PNG/WEBP files, whose real format was
 * verified by the scan worker and stored with a fixed image content type.
 * Rendered only inside <img>, never as a page in the portal's origin.
 */
export async function authorisePreview(userClient: SupabaseClient, adminClient: SupabaseClient, fileId: string): Promise<DownloadDecision> {
  const file = await releasedFile(userClient, fileId);
  if ('ok' in file) return file;
  if (!PREVIEWABLE.test(file.original_filename)) return { ok: false, reason: 'not_previewable' };
  const { data, error } = await adminClient.storage.from('project-files').createSignedUrl(file.object_path, PREVIEW_URL_TTL_SECONDS);
  if (error || !data) return { ok: false, reason: 'not_found' };
  return { ok: true, url: data.signedUrl, filename: file.original_filename };
}

/**
 * A rendered page of a released proof PDF (E3d). Access is checked as the user:
 * the page row is only visible when the underlying file is (RLS), and the PNG
 * was produced by the worker, never uploaded by a person.
 */
export async function authorisePdfPage(userClient: SupabaseClient, adminClient: SupabaseClient, fileId: string, page: number): Promise<DownloadDecision> {
  const file = await releasedFile(userClient, fileId);
  if ('ok' in file) return file;
  if (!Number.isInteger(page) || page < 1 || page > 1000) return { ok: false, reason: 'not_found' };
  const { data: row } = await userClient.from('file_preview_pages').select('object_path').eq('file_id', file.id).eq('page_number', page).maybeSingle();
  if (!row) return { ok: false, reason: 'not_previewable' };
  const { data, error } = await adminClient.storage.from('project-files').createSignedUrl(row.object_path, PREVIEW_URL_TTL_SECONDS);
  if (error || !data) return { ok: false, reason: 'not_found' };
  return { ok: true, url: data.signedUrl, filename: `${file.original_filename} page ${page}` };
}

const TEXT_READABLE = /\.(txt|csv)$/i;

/**
 * Plain-text preview (TXT/CSV): the same RLS lookup and release check as a
 * download, then a short-lived signed URL that the SERVER reads (only the first
 * few hundred KB). The text is shown escaped inside the portal page; the file is
 * never served to the browser as a document.
 */
export async function authoriseTextRead(userClient: SupabaseClient, adminClient: SupabaseClient, fileId: string): Promise<DownloadDecision> {
  const file = await releasedFile(userClient, fileId);
  if ('ok' in file) return file;
  if (!TEXT_READABLE.test(file.original_filename)) return { ok: false, reason: 'not_previewable' };
  const { data, error } = await adminClient.storage.from('project-files').createSignedUrl(file.object_path, DOWNLOAD_URL_TTL_SECONDS);
  if (error || !data) return { ok: false, reason: 'not_found' };
  return { ok: true, url: data.signedUrl, filename: file.original_filename };
}
