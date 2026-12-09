import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, ButtonLink, Card, EmptyState, PageHeader, SelectField, StatusBadge, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { ACTIVE_STATUSES, PRIORITY_LABELS, PROJECT_STATUS_LABELS, formatDate, formatDateTime, isoDaysAgo } from '@/lib/labels';
import { waitingOn } from '@/lib/projects';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Projects' };
type Search = { q?: string; org?: string; status?: string; category?: string; priority?: string; deadline?: string; sort?: string };

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export default async function AdminProjectsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const sp = await searchParams;
  const { q, org, category, priority, deadline, sort = 'activity' } = sp;
  const status = sp.status ?? 'active';
  const supabase = await createClient();

  let query = supabase.from('projects')
    .select('id, reference, title, status, priority, requested_completion_date, agreed_completion_date, last_activity_at, organisation:organisations!inner(id, name), category:project_categories(id, name), assignee:profiles!projects_assigned_admin_id_fkey(full_name, email), packages:proof_packages(status)');
  if (status === 'active') query = query.in('status', ACTIVE_STATUSES);
  else if (status !== 'all') query = query.eq('status', status as never);
  if (org) query = query.eq('organisation_id', org);
  if (category) query = query.eq('category_id', category);
  if (priority) query = query.eq('priority', priority as never);
  if (q) { const s = q.replace(/[%,()*]/g, ''); query = query.or(`title.ilike.%${s}%,reference.ilike.%${s}%`); }
  if (deadline === 'overdue') query = query.lt('agreed_completion_date', today());
  if (deadline === 'week') query = query.gte('agreed_completion_date', today()).lte('agreed_completion_date', inDays(7));
  if (deadline === 'none') query = query.is('agreed_completion_date', null);
  query = sort === 'deadline' ? query.order('agreed_completion_date', { ascending: true, nullsFirst: false })
    : sort === 'priority' ? query.order('priority', { ascending: false }).order('last_activity_at', { ascending: false })
    : query.order('last_activity_at', { ascending: false });

  const [{ data: projects }, { data: orgs }, { data: categories }] = await Promise.all([
    query.limit(200),
    supabase.from('organisations').select('id, name').order('name'),
    supabase.from('project_categories').select('id, name').order('sort_order'),
  ]);
  const ids = (projects ?? []).map((p) => p.id);

  // Inputs for the automatic "Waiting on" marker.
  const [{ data: msgs }, { data: uploads }] = ids.length ? await Promise.all([
    supabase.from('project_messages').select('project_id, created_at, author:profiles!project_messages_author_id_fkey(is_admin)').in('project_id', ids).order('created_at', { ascending: false }),
    supabase.from('project_files').select('project_id, released_at, uploader:profiles!project_files_uploaded_by_fkey(is_admin)')
      .in('project_id', ids).eq('status', 'available').in('category', ['source', 'message_attachment']).gte('released_at', isoDaysAgo(14)),
  ]) : [{ data: [] }, { data: [] }];
  const lastMsg = new Map<string, { at: string; fromClient: boolean; lastAdminAt?: string }>();
  for (const m of msgs ?? []) {
    const cur = lastMsg.get(m.project_id);
    const isAdmin = !!(m.author as { is_admin: boolean } | null)?.is_admin;
    if (!cur) lastMsg.set(m.project_id, { at: m.created_at, fromClient: !isAdmin, lastAdminAt: isAdmin ? m.created_at : undefined });
    else if (isAdmin && !cur.lastAdminAt) cur.lastAdminAt = m.created_at;
  }
  const newUpload = new Set<string>();
  for (const u of uploads ?? []) {
    if (!u.project_id || (u.uploader as { is_admin: boolean } | null)?.is_admin) continue;
    const lastAdmin = lastMsg.get(u.project_id)?.lastAdminAt;
    if (!lastAdmin || (u.released_at ?? '') > lastAdmin) newUpload.add(u.project_id);
  }

  const overdue = (p: { agreed_completion_date: string | null; status: string }) =>
    !!p.agreed_completion_date && p.agreed_completion_date < today() && ACTIVE_STATUSES.includes(p.status as never);

  return (
    <>
      <PageHeader eyebrow="Administration" title="Projects" description="Every client project, most recently active first."
        actions={<ButtonLink href="/admin/projects/new">New project</ButtonLink>} />
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <div>
            <label htmlFor="q" className="mb-1.5 block text-sm font-medium">Search</label>
            <input id="q" name="q" defaultValue={q} placeholder="Title or reference" className="block w-full rounded-xl border border-line px-3.5 py-2.5 text-sm" />
          </div>
          <SelectField label="Client" name="org" defaultValue={org ?? ''}>
            <option value="">All clients</option>{(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Status" name="status" defaultValue={status}>
            <option value="active">All active</option><option value="all">Everything</option>
            {Object.entries(PROJECT_STATUS_LABELS).filter(([k]) => k !== 'awaiting_review').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
          <SelectField label="Category" name="category" defaultValue={category ?? ''}>
            <option value="">All categories</option>{(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <SelectField label="Priority" name="priority" defaultValue={priority ?? ''}>
            <option value="">Any priority</option>{Object.entries(PRIORITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectField>
          <SelectField label="Deadline" name="deadline" defaultValue={deadline ?? ''}>
            <option value="">Any</option><option value="overdue">Overdue</option><option value="week">Due within 7 days</option><option value="none">No agreed date</option>
          </SelectField>
          <SelectField label="Sort" name="sort" defaultValue={sort}>
            <option value="activity">Recent activity</option><option value="deadline">Agreed deadline</option><option value="priority">Priority</option>
          </SelectField>
          <button className={buttonStyles.secondary}>Apply</button>
        </form>
      </Card>
      <Card>
        {(projects ?? []).length === 0 ? <EmptyState title="No projects match" /> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr>{['Project', 'Client', 'Status', 'Priority', 'Red Cherry contact', 'Requested', 'Agreed', 'Last activity', 'Outstanding action'].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects!.map((p) => {
                  const w = waitingOn({ status: p.status, lastMessageFromClient: !!lastMsg.get(p.id)?.fromClient, newClientUpload: newUpload.has(p.id), proofStatuses: (p.packages ?? []).map((k) => k.status) });
                  const a = p.assignee as { full_name: string | null; email: string } | null;
                  return (
                    <tr key={p.id} className="align-top hover:bg-cherry-50/40" data-testid="project-row">
                      <td className="px-2 py-3"><Link href={`/admin/projects/${p.id}`} className="font-medium hover:text-cherry-800">{p.title}</Link>
                        <p className="text-xs text-ink-faint">{p.reference}{p.category ? ` · ${p.category.name}` : ''}</p></td>
                      <td className="px-2 py-3">{p.organisation.name}</td>
                      <td className="px-2 py-3"><StatusBadge status={p.status} /></td>
                      <td className="px-2 py-3">{p.priority === 'urgent' || p.priority === 'high' ? <Badge tone="cherry">{PRIORITY_LABELS[p.priority]}</Badge> : PRIORITY_LABELS[p.priority]}</td>
                      <td className="px-2 py-3 text-ink-soft">{a?.full_name ?? a?.email ?? '—'}</td>
                      <td className="px-2 py-3 text-ink-soft">{formatDate(p.requested_completion_date)}</td>
                      <td className={`px-2 py-3 ${overdue(p) ? 'font-medium text-cherry-700' : 'text-ink-soft'}`}>{formatDate(p.agreed_completion_date)}{overdue(p) && ' · overdue'}</td>
                      <td className="px-2 py-3 text-ink-soft">{formatDateTime(p.last_activity_at)}</td>
                      <td className="px-2 py-3">
                        {w.who && <Badge tone={w.who === 'client' ? 'progress' : 'attention'}>Waiting on: {w.who === 'client' ? 'Client' : 'Red Cherry'}</Badge>}
                        {w.action && <p className="mt-1 text-xs text-ink-soft">{w.action}</p>}
                      </td>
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
