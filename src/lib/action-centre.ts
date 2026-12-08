import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './supabase/database.types';

/**
 * Action Centre (enhancement E4a). Every item is derived from a live business
 * record, so it disappears only when the underlying work is done (the request is
 * decided, the feedback resolved, the files sent…). "Seen" markers only change
 * whether an item is highlighted as new.
 */
export const ACTION_CATEGORIES = {
  requests: 'Job requests to review',
  feedback: 'Feedback to action',
  changes: 'Proofs with changes requested',
  concepts: 'Concept decisions to develop',
  final: 'Approved: final files to send',
  launch: 'Websites to launch',
  brand: 'Brand assets to check',
  drafts: 'Proofs not yet published',
  email: 'Email problems',
} as const;
export type ActionCategory = keyof typeof ACTION_CATEGORIES;

export type ActionItem = {
  key: string; category: ActionCategory; title: string; detail: string; client: string | null; clientId: string | null;
  since: string; href: string; isNew: boolean;
};

type Db = SupabaseClient<Database>;
type Named = { id?: string; name: string } | null;
const latest = (...d: Array<string | null | undefined>) => d.filter(Boolean).sort().at(-1) ?? new Date(0).toISOString();

export async function loadAdminActions(supabase: Db, adminId: string): Promise<ActionItem[]> {
  const pkgCols = 'id, title, proof_type, project_id, organisation_id, updated_at, project:projects!inner(title, organisation:organisations!inner(id, name))';
  const [requests, feedback, packages, finals, brand, email, reads] = await Promise.all([
    supabase.from('job_requests').select('id, title, status, submitted_at, updated_at, organisation:organisations!inner(id, name)').in('status', ['submitted', 'under_review']),
    supabase.from('artwork_feedback').select('id, kind, body, status, created_at, project_id, proof_package_id, project:projects!inner(title, organisation:organisations!inner(id, name)), package:proof_packages!artwork_feedback_package_fk(title), amendments:artwork_feedback_amendments(created_at)')
      .in('status', ['submitted', 'acknowledged', 'in_progress']),
    supabase.from('proof_packages').select(`${pkgCols}, status, launch_status, concept_closed_at`).or('status.in.(changes_requested,approved,draft),and(status.eq.direction_selected,concept_closed_at.is.null)'),
    supabase.from('package_final_files').select('proof_package_id'),
    supabase.from('brand_assets').select('id, title, organisation_id, updated_at, created_at, organisation:organisations!inner(id, name)').eq('status', 'pending_verification'),
    supabase.from('notification_outbox').select('id, created_at').in('status', ['failed', 'dead']),
    supabase.from('admin_action_reads').select('item_key, seen_at').eq('admin_id', adminId),
  ]);
  const seen = new Map((reads.data ?? []).map((r) => [r.item_key, r.seen_at]));
  const sent = new Set((finals.data ?? []).map((f) => f.proof_package_id));
  const items: Omit<ActionItem, 'isNew'>[] = [];

  for (const r of requests.data ?? []) {
    const org = r.organisation as unknown as Named;
    items.push({ key: `request:${r.id}`, category: 'requests', title: r.title, detail: r.status === 'submitted' ? 'New job request' : 'Under review',
      client: org?.name ?? null, clientId: org?.id ?? null, since: latest(r.submitted_at, r.updated_at), href: `/admin/requests/${r.id}` });
  }
  for (const f of feedback.data ?? []) {
    const p = f.project as unknown as { title: string; organisation: Named };
    const pkg = f.package as unknown as { title: string } | null;
    const amended = (f.amendments ?? []).map((a) => a.created_at);
    items.push({ key: `feedback:${f.id}`, category: 'feedback', title: `${f.kind === 'change_request' ? 'Change request' : 'Comment'} on ${pkg?.title ?? 'a proof'}`,
      detail: `${p.title}${amended.length ? ' · client added more' : ''} · ${f.status.replace('_', ' ')}`, client: p.organisation?.name ?? null, clientId: p.organisation?.id ?? null,
      since: latest(f.created_at, ...amended), href: `/admin/projects/${f.project_id}/proofs/${f.proof_package_id}#feedback` });
  }
  for (const k of packages.data ?? []) {
    const p = k.project as unknown as { title: string; organisation: Named };
    const base = { client: p.organisation?.name ?? null, clientId: p.organisation?.id ?? null, since: k.updated_at, href: `/admin/projects/${k.project_id}/proofs/${k.id}` };
    if (k.status === 'changes_requested') items.push({ ...base, key: `changes:${k.id}`, category: 'changes', title: k.title, detail: `${p.title} · publish a revised version` });
    else if (k.status === 'direction_selected') items.push({ ...base, key: `concept:${k.id}`, category: 'concepts', title: k.title, detail: `${p.title} · develop the selected concept` });
    else if (k.status === 'draft') items.push({ ...base, key: `draft:${k.id}`, category: 'drafts', title: k.title, detail: `${p.title} · not yet sent to the client` });
    else if (k.status === 'approved' && k.proof_type === 'artwork' && !sent.has(k.id)) items.push({ ...base, key: `final:${k.id}`, category: 'final', title: k.title, detail: `${p.title} · send the final files` });
    else if (k.status === 'approved' && k.proof_type === 'website_preview' && k.launch_status !== 'launched') items.push({ ...base, key: `launch:${k.id}`, category: 'launch', title: k.title, detail: `${p.title} · ${k.launch_status === 'ready_for_launch' ? 'ready for launch' : 'complete the launch checklist'}` });
  }
  for (const b of brand.data ?? []) {
    const org = b.organisation as unknown as Named;
    items.push({ key: `brand:${b.id}`, category: 'brand', title: b.title, detail: 'Uploaded by the client — awaiting Red Cherry check', client: org?.name ?? null, clientId: org?.id ?? null,
      since: latest(b.created_at, b.updated_at), href: `/admin/organisations/${b.organisation_id}/brand` });
  }
  const problems = email.data ?? [];
  if (problems.length) {
    items.push({ key: 'email:problems', category: 'email', title: `${problems.length} email notification${problems.length === 1 ? '' : 's'} could not be delivered`, detail: 'Check the address or resend',
      client: null, clientId: null, since: latest(...problems.map((p) => p.created_at)), href: '/admin/notifications?status=problem' });
  }
  return items
    .map((i) => ({ ...i, isNew: !seen.has(i.key) || new Date(seen.get(i.key)!) < new Date(i.since) }))
    .sort((a, b) => b.since.localeCompare(a.since));
}
