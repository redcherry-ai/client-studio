import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader, SelectField, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { FEEDBACK_STATUS_LABELS } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Client feedback' };

const OPEN = ['submitted', 'acknowledged', 'in_progress'] as const;
const RANK: Record<string, number> = { submitted: 0, acknowledged: 1, in_progress: 2, resolved: 3, superseded: 4 };
type Search = { status?: string; org?: string; type?: string; kind?: string };

const tone = (s: string) => (s === 'submitted' ? 'attention' : s === 'resolved' ? 'success' : s === 'superseded' ? 'muted' : 'progress') as 'attention' | 'success' | 'muted' | 'progress';

export default async function AdminFeedbackPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const { status = 'open', org, type, kind } = await searchParams;
  const supabase = await createClient();

  let q = supabase.from('artwork_feedback')
    .select('id, kind, body, status, created_at, project_id, proof_package_id, author:profiles!artwork_feedback_author_id_fkey(full_name, email), package:proof_packages!artwork_feedback_package_fk!inner(id, title, proof_type), project:projects!artwork_feedback_project_id_organisation_id_fkey!inner(id, title, reference, organisation:organisations!inner(id, name)), version:artwork_versions!artwork_feedback_artwork_version_id_organisation_id_fkey(version_number), items:artwork_feedback_items(id, status), files:artwork_feedback_files(file_id)');
  if (status === 'open') q = q.in('status', [...OPEN]);
  else if (status in FEEDBACK_STATUS_LABELS) q = q.eq('status', status as never);
  if (org) q = q.eq('organisation_id', org);
  if (type === 'artwork' || type === 'website_preview') q = q.eq('package.proof_type', type);
  if (kind === 'change_request' || kind === 'comment') q = q.eq('kind', kind);
  const [{ data }, { data: orgs }] = await Promise.all([
    q.order('created_at', { ascending: true }).limit(300),
    supabase.from('organisations').select('id, name').order('name'),
  ]);
  // Unresolved first; within each status, oldest first (waiting longest).
  const rows = [...(data ?? [])].sort((a, b) => RANK[a.status] - RANK[b.status] || a.created_at.localeCompare(b.created_at));

  return (
    <>
      <PageHeader eyebrow="Administration" title="Client feedback" description="Every change request and comment on proofs and website previews. Unresolved feedback is listed first, longest-waiting at the top." />
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
          <SelectField label="Status" name="status" defaultValue={status}>
            <option value="open">Unresolved</option>
            <option value="all">All</option>
            {Object.entries(FEEDBACK_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <SelectField label="Client" name="org" defaultValue={org ?? ''}>
            <option value="">All clients</option>
            {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Proof type" name="type" defaultValue={type ?? ''}>
            <option value="">Artwork and websites</option>
            <option value="artwork">Artwork proofs</option>
            <option value="website_preview">Website previews</option>
          </SelectField>
          <SelectField label="Kind" name="kind" defaultValue={kind ?? ''}>
            <option value="">Change requests and comments</option>
            <option value="change_request">Change requests</option>
            <option value="comment">Comments</option>
          </SelectField>
          <button className={buttonStyles.secondary}>Apply</button>
        </form>
      </Card>
      <Card>
        {rows.length === 0 ? <EmptyState title="Nothing here">{status === 'open' ? 'All client feedback has been dealt with.' : 'No feedback matches these filters.'}</EmptyState> : (
          <ul className="divide-y divide-line">
            {rows.map((f) => {
              const openItems = (f.items ?? []).filter((i) => !['resolved', 'superseded'].includes(i.status)).length;
              return (
                <li key={f.id} data-testid="feedback-row">
                  <Link href={`/admin/projects/${f.project_id}/proofs/${f.proof_package_id}#fb-${f.id}`} className="flex flex-wrap items-start gap-3 px-2 py-3 hover:bg-cherry-50/40">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{f.package.title} <span className="font-normal text-ink-soft">· v{f.version?.version_number} · {f.project.title}</span></p>
                      <p className="text-xs text-ink-faint">{f.project.organisation.name} · {f.author?.full_name ?? f.author?.email} · {formatDateTime(f.created_at)}
                        {(f.items ?? []).length > 0 && ` · ${openItems} of ${(f.items ?? []).length} page items open`}
                        {(f.files ?? []).length > 0 && ` · ${(f.files ?? []).length} attachment${(f.files ?? []).length === 1 ? '' : 's'}`}</p>
                      {f.body && <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{f.body}</p>}
                    </div>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={f.kind === 'change_request' ? 'attention' : 'neutral'}>{f.kind === 'change_request' ? 'Change request' : 'Comment'}</Badge>
                      {f.package.proof_type === 'website_preview' && <Badge>Website</Badge>}
                      <Badge tone={tone(f.status)}>{FEEDBACK_STATUS_LABELS[f.status as keyof typeof FEEDBACK_STATUS_LABELS]}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
