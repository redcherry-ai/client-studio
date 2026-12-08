import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export const DEFAULT_STEPS = [0, 3, 7];

export const REMINDER_ERRORS: Record<string, string> = {
  not_awaiting_review: 'This proof is not waiting for the client, so there is nothing to remind them about.',
  project_paused: 'The project is on hold or closed, so reminders are not sent.',
  organisation_inactive: 'This client is not active.',
  reminder_recently_sent: 'A reminder was sent in the last hour. Try again later.',
  no_recipients: 'No one at the client can currently receive this reminder.',
  invalid_reminder_steps: 'Use one to three numbers of days, each from 0 to 30 (for example 0, 3, 7).',
};
export const reminderError = (m: string | undefined) => REMINDER_ERRORS[m ?? ''] ?? 'That could not be saved.';

/** "0, 3, 7" → [0, 3, 7]; null when the text is not a list of whole numbers. */
export function parseSteps(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  return parts.map(Number);
}

export function describeSteps(steps: number[]): string {
  return [...steps].sort((a, b) => a - b).map((s) => (s === 0 ? 'on the review date' : `${s} day${s === 1 ? '' : 's'} late`)).join(', then ');
}

export const OUTCOME_LABELS: Record<string, string> = {
  sent: 'Sent',
  skipped_no_recipients: 'Not sent — no one to send to',
  skipped_later_step: 'Skipped — a later reminder was already due',
};

export type ReminderRow = { id: string; kind: string; step: number | null; outcome: string; recipients: number; created_at: string; version_number: number | null };

export async function loadReminders(supabase: SupabaseClient, pkgId: string, orgId: string) {
  const [{ data: pkg }, { data: org }, { data: rows }] = await Promise.all([
    supabase.from('proof_packages').select('reminder_steps, reminders_paused').eq('id', pkgId).single(),
    supabase.from('organisations').select('reminders_enabled, reminder_steps').eq('id', orgId).single(),
    supabase.from('proof_reminders').select('id, kind, step, outcome, recipients, created_at, version:artwork_versions(version_number)')
      .eq('proof_package_id', pkgId).order('created_at', { ascending: false }).limit(30),
  ]);
  return {
    paused: pkg?.reminders_paused ?? false,
    ownSteps: (pkg?.reminder_steps as number[] | null) ?? null,
    orgEnabled: org?.reminders_enabled ?? true,
    orgSteps: (org?.reminder_steps as number[] | null) ?? DEFAULT_STEPS,
    history: (rows ?? []).map((r) => ({ ...r, version_number: (r.version as unknown as { version_number: number } | null)?.version_number ?? null })) as ReminderRow[],
  };
}
