import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './supabase/database.types';

type Db = SupabaseClient<Database>;

export const ONBOARDING_NOTICE =
  'These are helpful set-up steps. They never stop you sending job requests, and ticking them is not a legal agreement or acknowledgement.';
export const KIND_LABELS = { task: 'Task', upload: 'Upload to your Brand Hub', confirm: 'Read and confirm' } as const;

export type OnboardingTask = {
  id: string; sort_order: number; title: string; help_text: string | null; kind: keyof typeof KIND_LABELS; required: boolean;
  brand_section: string | null; status: 'open' | 'done' | 'skipped'; note: string | null; completed_at: string | null;
  asset: { id: string; title: string; status: string } | null; completer: { full_name: string | null; email: string } | null;
};
export type Onboarding = { id: string; name: string; assigned_at: string; completed_at: string | null; tasks: OnboardingTask[] };

/** The organisation's checklists, newest first (RLS: members of the organisation and Red Cherry only). */
export async function loadOnboarding(supabase: Db, orgId: string): Promise<Onboarding[]> {
  const { data } = await supabase.from('organisation_onboarding')
    .select('id, name, assigned_at, completed_at, tasks:organisation_onboarding_tasks(id, sort_order, title, help_text, kind, required, brand_section, status, note, completed_at, asset:brand_assets(id, title, status), completer:profiles!organisation_onboarding_tasks_completed_by_fkey(full_name, email))')
    .eq('organisation_id', orgId).order('assigned_at', { ascending: false });
  return ((data ?? []) as unknown as Onboarding[]).map((o) => ({ ...o, tasks: [...o.tasks].sort((a, b) => a.sort_order - b.sort_order) }));
}

export const progress = (o: Onboarding) => ({ done: o.tasks.filter((t) => t.status !== 'open').length, total: o.tasks.length });

export function onboardingError(code: string | undefined): string {
  switch (code) {
    case 'required_task': return 'This item is needed, so it cannot be marked as not applicable.';
    case 'upload_required': return 'Upload a file for this item first.';
    case 'invalid_brand_asset': return 'That file cannot be used for this item.';
    case 'onboarding_already_open': return 'This client already has a checklist in progress.';
    case 'template_empty': return 'Add at least one item to the template first.';
    case 'template_not_found': return 'That template is no longer available.';
    case 'not_authorised': return 'Only client managers (or Red Cherry) can update the checklist.';
    default: return 'Something went wrong. Please try again.';
  }
}
