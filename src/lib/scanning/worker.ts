import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scanner } from './clamd';

type ClaimedFile = { id: string; object_path: string; original_filename: string; size_bytes: number; category: string };

const IMAGE_TYPES: Record<string, { contentType: string; check: (b: Uint8Array) => boolean }> = {
  jpg: { contentType: 'image/jpeg', check: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { contentType: 'image/jpeg', check: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { contentType: 'image/png', check: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v) },
  webp: {
    contentType: 'image/webp',
    check: (b) => String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
  },
};

/**
 * Raster images (used for safe previews) must really be the format their
 * extension claims. Returns the fixed content type to store, or null if the
 * bytes do not match. Non-image files are stored as opaque downloads.
 */
export function releaseContentType(filename: string, bytes: Uint8Array): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase() ?? '';
  const image = IMAGE_TYPES[ext];
  if (!image) return 'application/octet-stream';
  return image.check(bytes) ? image.contentType : null;
}
export type ScanSummary = { claimed: number; released: number; infected: number; errors: number };

/** Architectural maximum; the active limit comes from app_settings (50 MB at launch). */
const CEILING_BYTES = 104_857_600;

/**
 * Scan worker. Runs with the service role on the scanning host (next to clamd).
 *   quarantine object → verify size → SHA-256 → clamd
 *     clean    → copy to project-files, delete quarantine copy, release
 *     infected → delete, reject, alert administrators
 *     error    → leave for retry (max 5 attempts, then rejected)
 * Safe to run concurrently: files are claimed with SKIP LOCKED.
 */
export async function processScanQueue(admin: SupabaseClient, scanner: Scanner, limit = 5): Promise<ScanSummary> {
  const { data, error } = await admin.rpc('claim_files_for_scan', { p_limit: limit });
  if (error) throw error;
  const files = (data ?? []) as ClaimedFile[];
  const { data: activeLimit } = await admin.rpc('get_max_upload_bytes');
  const maxBytes = Math.min(Number(activeLimit) || 52_428_800, CEILING_BYTES);
  const summary: ScanSummary = { claimed: files.length, released: 0, infected: 0, errors: 0 };

  for (const file of files) {
    const record = (result: string, extra: Record<string, unknown> = {}) =>
      admin.rpc('record_scan_result', { p_file_id: file.id, p_result: result, ...extra }).throwOnError();
    try {
      const { data: blob, error: dlError } = await admin.storage.from('quarantine').download(file.object_path);
      if (dlError || !blob) throw new Error(`download failed: ${dlError?.message ?? 'no data'}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length > maxBytes) {
        await admin.storage.from('quarantine').remove([file.object_path]);
        await record('invalid', { p_detail: `Rejected: ${bytes.length} bytes exceeds the ${Math.round(maxBytes / 1048576)} MB limit` });
        summary.infected++;
        continue;
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const contentType = releaseContentType(file.original_filename, bytes);
      if (!contentType) {
        await admin.storage.from('quarantine').remove([file.object_path]);
        await record('invalid', { p_detail: 'The file content does not match its image type' });
        summary.infected++;
        continue;
      }
      const verdict = await scanner.scan(bytes);

      if (verdict.result === 'clean') {
        const { error: upError } = await admin.storage.from('project-files')
          .upload(file.object_path, bytes, { upsert: true, contentType });
        if (upError) throw new Error(`release copy failed: ${upError.message}`);
        await record('clean', { p_sha256: sha256, p_size_bytes: bytes.length });
        await admin.storage.from('quarantine').remove([file.object_path]);
        summary.released++;
      } else if (verdict.result === 'infected') {
        await admin.storage.from('quarantine').remove([file.object_path]);
        await record('infected', { p_detail: verdict.signature });
        summary.infected++;
      } else {
        await record('error', { p_detail: verdict.detail });
        summary.errors++;
      }
    } catch (e) {
      summary.errors++;
      try {
        await record('error', { p_detail: e instanceof Error ? e.message : String(e) });
      } catch {
        /* row stays locked; reclaimed after 15 minutes */
      }
    }
  }
  return summary;
}

/** Remove upload slots that were never completed (default: older than 24 hours). */
export async function cleanupAbandonedUploads(admin: SupabaseClient, olderThan = '24 hours'): Promise<number> {
  const { data, error } = await admin.rpc('cleanup_abandoned_uploads', { p_older_than: olderThan });
  if (error) throw error;
  const rows = (data ?? []) as { bucket: string; object_path: string }[];
  if (rows.length) await admin.storage.from('quarantine').remove(rows.map((r) => r.object_path));
  return rows.length;
}
