/**
 * Per-file upload limit shown to users and checked before an upload starts.
 * The storage bucket limit is the real enforcement; keep the two in step:
 *   Supabase Free plan → 50 MB (current, decision 1 Dec 2026)
 *   Supabase Pro plan  → 100 MB (confirmed requirement) — set
 *   NEXT_PUBLIC_MAX_UPLOAD_MB=100 and run scripts/set-upload-limit.mjs --mb 100
 * The database rejects anything over 100 MB regardless.
 */
export const HARD_CEILING_MB = 100;

export function maxUploadMb(raw = process.env.NEXT_PUBLIC_MAX_UPLOAD_MB): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.min(Math.floor(n), HARD_CEILING_MB);
}

export const maxUploadBytes = (raw?: string) => maxUploadMb(raw) * 1024 * 1024;

export function uploadTooLargeMessage(raw?: string): string {
  return `Files can be up to ${maxUploadMb(raw)} MB each. For larger files, please contact Red Cherry.`;
}
