import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FILE_CATEGORY_LABELS } from './labels';

export const STORAGE_THRESHOLDS = [70, 85, 95] as const;

export const STORAGE_CATEGORY_LABELS: Record<string, string> = {
  ...FILE_CATEGORY_LABELS,
  brand_asset: 'Brand Hub files',
  preview: 'PDF page previews',
  unlinked: 'Stored with no portal record',
};

export const CLEANUP_REASONS: Record<string, string> = {
  unlinked: 'Stored bytes with no portal record (an upload that never registered)',
  abandoned_upload: 'Upload started more than a day ago and never finished',
  rejected_upload: 'Rejected or removed file whose bytes are still stored',
};

export type StorageUsage = {
  measured_at: string;
  source: string;
  total_bytes: number;
  object_count: number;
  allowance_bytes: number;
  recorded_bytes: number;
  by_category: Array<{ category: string; bytes: number; objects: number }>;
  by_organisation: Array<{ organisation_id: string | null; name: string | null; bytes: number; objects: number }>;
  by_project: Array<{ project_id: string; name: string; organisation: string; bytes: number; objects: number }>;
  alerts: Array<{ threshold: number; raised_at: string }>;
  history: Array<{ day: string; bytes: number }>;
};

export type CleanupCandidate = {
  reason: string; bucket: string; object_path: string; bytes: number | null; since: string;
  file_id: string | null; organisation_id: string | null; organisation_name: string | null; filename: string | null;
};

export function percentUsed(used: number, allowance: number): number {
  return allowance > 0 ? Math.round((used * 1000) / allowance) / 10 : 0;
}

/** Highest warning level reached (0 when under 70 %). */
export function warningLevel(percent: number): number {
  return [...STORAGE_THRESHOLDS].reverse().find((t) => percent >= t) ?? 0;
}

export async function loadStorage(supabase: SupabaseClient) {
  const [usage, cleanup] = await Promise.all([
    supabase.rpc('admin_storage_usage'),
    supabase.rpc('storage_cleanup_candidates'),
  ]);
  if (usage.error) throw new Error('Could not load storage figures.');
  return { usage: usage.data as StorageUsage, cleanup: (cleanup.data ?? []) as CleanupCandidate[] };
}
