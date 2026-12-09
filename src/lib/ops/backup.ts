/**
 * Off-server backups for the one-server setup. Backups are encrypted with `age` to a
 * public key before they leave the server, so the server (and the storage bucket)
 * can never read them back; only the private key, kept offline, can.
 * Uploads use curl's built-in AWS signing, which works with any S3-compatible
 * bucket (Cloudflare R2, Backblaze B2, AWS S3) without another dependency.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type BackupKind = 'db' | 'files';

export function backupKey(kind: BackupKind, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z'); // 20261209T153000Z
  return kind === 'db' ? `db/${stamp}.dump.age` : `files/${stamp}.tar.age`;
}

/** Tables whose rows are bookkeeping that a fresh project's migrations recreate. */
export const DB_SCHEMAS = ['public', 'private', 'auth', 'storage'];

export function pgDumpArgs(): string[] {
  return ['--format=custom', '--no-owner', '--no-privileges', ...DB_SCHEMAS.map((s) => `--schema=${s}`)];
}

export type S3Target = { endpoint: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string };

/** curl arguments for a signed PUT of a local file. The secret goes in --user, read from argv by curl only. */
export function curlUploadArgs(t: S3Target, key: string, file: string): string[] {
  const url = `${t.endpoint.replace(/\/+$/, '')}/${encodeURIComponent(t.bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return ['--fail-with-body', '--silent', '--show-error', '--aws-sigv4', `aws:amz:${t.region}:s3`, '--user', `${t.accessKeyId}:${t.secretAccessKey}`, '--upload-file', file, url];
}

export function s3TargetFromEnv(env: Record<string, string | undefined>): S3Target | null {
  const { BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_REGION, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY } = env;
  if (!BACKUP_S3_ENDPOINT || !BACKUP_S3_BUCKET || !BACKUP_S3_ACCESS_KEY_ID || !BACKUP_S3_SECRET_ACCESS_KEY) return null;
  return { endpoint: BACKUP_S3_ENDPOINT, bucket: BACKUP_S3_BUCKET, region: BACKUP_S3_REGION || 'auto', accessKeyId: BACKUP_S3_ACCESS_KEY_ID, secretAccessKey: BACKUP_S3_SECRET_ACCESS_KEY };
}

export type StoredObject = { path: string; contentType: string };

/** Every object in a bucket with its content type (Storage lists one folder level at a time). */
export async function listAllObjects(admin: SupabaseClient, bucket: string, prefix = ''): Promise<StoredObject[]> {
  const out: StoredObject[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Listing ${bucket}/${prefix}: ${error.message}`);
    for (const item of data ?? []) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id === null) out.push(...(await listAllObjects(admin, bucket, path))); // a folder
      else out.push({ path, contentType: (item.metadata as { mimetype?: string } | null)?.mimetype || 'application/octet-stream' });
    }
    if (!data || data.length < 1000) return out;
  }
}

/** Written beside the files in every file backup, so a restore puts back the exact content types. */
export type FilesManifest = { createdAt: string; objects: Array<{ bucket: string; path: string; contentType: string; bytes: number }> };
