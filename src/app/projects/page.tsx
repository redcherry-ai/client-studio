import type { Metadata } from 'next';
import Link from 'next/link';
import { PortalFrame } from '@/components/portal-frame';
import { Card, EmptyState, PageHeader, SelectField, StatusBadge, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { ACTIVE_STATUSES, CLIENT_ACTION_TEXT, formatDate, formatDateTime, type ProjectStatus } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Projects' };

export default async function ClientProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; status?: string }> }) {
  const user = await requireUser();
  const { q, category, status = 'active' } = await searchParams;
  const supabase = await createClient();
  // RLS: only projects this person may see — search, filters and counts never include anyone else's.
  let query = supabase.from('projects')
    .select('id, reference, title, status, agreed_completion_date, last_activity_at, category:project_categories(name)')
    .order('last_activity_at', { ascending: false });
  if (q) query = query.ilike('title', `%${q.replace(/[%,()*]/g, '')}%`);
  if (category) query = query.eq('category_id', category);
  if (status === 'active') query = query.in('status', ACTIVE_STATUSES);
  else if (status === 'completed') query = query.in('status', ['completed', 'declined']);
  else if (status === 'archived') query = query.eq('status', 'archived');
  const [{ data: projects }, { data: categories }] = await Promise.all([
    query, supabase.from('project_categories').select('id, name').order('sort_order'),
  ]);

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="Projects" title="Your projects" />
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor="q" className="mb-1.5 block text-sm font-medium">Search by title</label>
            <input id="q" name="q" defaultValue={q} className="block w-full rounded-xl border border-line px-3.5 py-2.5 text-sm" />
          </div>
          <SelectField label="Category" name="category" defaultValue={category ?? ''}>
            <option value="">All</option>{(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <SelectField label="Show" name="status" defaultValue={status}>
            <option value="active">Active</option><option value="completed">Completed</option><option value="archived">Archived</option>
          </SelectField>
          <button className={buttonStyles.secondary}>Search</button>
        </form>
      </Card>
      <Card>
        {(projects ?? []).length === 0 ? <EmptyState title="No projects found" /> : (
          <ul className="divide-y divide-line">
            {projects!.map((p) => (
              <li key={p.id}>
                <Link href={`/projects/${p.id}`} className="-mx-3 flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3.5 hover:bg-cherry-50/50">
                  <span><span className="block font-medium">{p.title}</span>
                    <span className="text-xs text-ink-faint">{p.reference}{p.category ? ` · ${p.category.name}` : ''} · updated {formatDateTime(p.last_activity_at)}
                      {p.agreed_completion_date ? ` · due ${formatDate(p.agreed_completion_date)}` : ''}</span>
                    {CLIENT_ACTION_TEXT[p.status as ProjectStatus] && <span className="mt-1 block text-xs font-medium text-warn-700">{CLIENT_ACTION_TEXT[p.status as ProjectStatus]}</span>}</span>
                  <StatusBadge status={p.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </PortalFrame>
  );
}
