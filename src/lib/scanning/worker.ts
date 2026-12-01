import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Scanner } from './clamd';

type ClaimedFile = { id: string; object_path: string; original_filename: string; size_bytes: number };
export type ScanSummary = { claimed: number; released: number; infected: number; errors: number };

/** Hard ceiling from the confirmed requirement; buckets may be lower. */
const MAX_BYTES = 104_857_600;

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
  const summary: ScanSummary = { claimed: files.length, released: 0, infected: 0, errors: 0 };

  for (const file of files) {
    const record = (result: string, extra: Record<string, unknown> = {}) =>
      admin.rpc('record_scan_result', { p_file_id: file.id, p_result: result, ...extra }).throwOnError();
    try {
      const { data: blob, error: dlError } = await admin.storage.from('quarantine').download(file.object_path);
      if (dlError || !blob) throw new Error(`download failed: ${dlError?.message ?? 'no data'}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.length > MAX_BYTES) {
        await admin.storage.from('quarantine').remove([file.object_path]);
        await record('infected', { p_detail: `Rejected: ${bytes.length} bytes exceeds the 100 MB limit` });
        summary.infected++;
        continue;
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const verdict = await scanner.scan(bytes);

      if (verdict.result === 'clean') {
        const { error: upError } = await admin.storage.from('project-files')
          .upload(file.object_path, bytes, { upsert: true, contentType: 'application/octet-stream' });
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
