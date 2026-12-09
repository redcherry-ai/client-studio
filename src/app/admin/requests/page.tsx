import type { Metadata } from 'next';
import Link from 'next/link';
import { RequestStatusBadge } from '@/components/requests';
import { Card, EmptyState, PageHeader, SelectField, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { REQUEST_STATUS_LABELS, formatDate } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'New job requests' };

const OPEN = ['submitted', 'under_review', 'awaiting_information'] as const;
type Search = { status?: string; org?: string; category?: string; sort?: string };

export default async function AdminRequestsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const { status = 'open', org, category, sort = 'newest' } = await searchParams;
  const supabase = await createClient();

  let q = supabase.from('job_requests')
    .select('id, title, status, submitted_at, preferred_deadline, briefing_method, organisation:organisations!inner(id, name), category:project_categories(id, name), files:project_files(id, status, category)')
    .neq('status', 'draft');
  if (status === 'open') q = q.in('status', [...OPEN]);
  else if (status in REQUEST_STATUS_LABELS && status !== 'all') q = q.eq('status', status as never);
  if (org) q = q.eq('organisation_id', org);
  if (category) q = q.eq('category_id', category);
  q = sort === 'deadline' ? q.order('preferred_deadline', { ascending: true, nullsFirst: false })
    : q.order('submitted_at', { ascending: sort === 'oldest' });

  const [{ data: requests }, { data: orgs }, { data: categories }] = await Promise.all([
    q.limit(200),
    supabase.from('organisations').select('id, name').order('name'),
    supabase.from('project_categories').select('id, name').order('sort_order'),
  ]);

  return (
    <>
      <PageHeader eyebrow="Administration" title="New job requests" description="Review requests, ask for more information, accept them as projects or decline them."
        actions={<Link href="/admin/templates" className={buttonStyles.secondary}>Briefing templates</Link>} />
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] sm:items-end">
          <SelectField label="Status" name="status" defaultValue={status}>
            <option value="open">Needs action</option>
            <option value="all">All</option>
            {Object.entries(REQUEST_STATUS_LABELS).filter(([k]) => k !== 'draft').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <SelectField label="Client" name="org" defaultValue={org ?? ''}>
            <option value="">All clients</option>
            {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Category" name="category" defaultValue={category ?? ''}>
            <option value="">All categories</option>
            {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <SelectField label="Sort" name="sort" defaultValue={sort}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="deadline">Requested deadline</option>
          </SelectField>
          <button className={buttonStyles.secondary}>Apply</button>
        </form>
      </Card>
      <Card>
        {(requests ?? []).length === 0 ? <EmptyState title="No requests match">New requests appear here as soon as a client submits them.</EmptyState> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr>{['Client', 'Job', 'Category', 'Submitted', 'Requested deadline', 'Files', 'Status'].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {requests!.map((r) => {
                  const files = (r.files ?? []).filter((f) => f.status !== 'deleted' && f.category !== 'moodboard_image').length;
                  return (
                    <tr key={r.id} className="hover:bg-cherry-50/40">
                      <td className="px-2 py-3">{r.organisation.name}</td>
                      <td className="px-2 py-3"><Link href={`/admin/requests/${r.id}`} className="font-medium hover:text-cherry-800">{r.title}</Link>
                        {r.briefing_method !== 'written' && <span className="ml-2 text-xs text-ink-faint">+ mood board</span>}</td>
                      <td className="px-2 py-3 text-ink-soft">{r.category?.name ?? '—'}</td>
                      <td className="px-2 py-3 text-ink-soft">{formatDate(r.submitted_at)}</td>
                      <td className="px-2 py-3 text-ink-soft">{formatDate(r.preferred_deadline)}</td>
                      <td className="px-2 py-3 tabular-nums">{files}</td>
                      <td className="px-2 py-3"><RequestStatusBadge status={r.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
