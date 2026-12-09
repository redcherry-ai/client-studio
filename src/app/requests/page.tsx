import type { Metadata } from 'next';
import Link from 'next/link';
import { PortalFrame } from '@/components/portal-frame';
import { RequestStatusBadge } from '@/components/requests';
import { ButtonLink, Card, EmptyState, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatDate } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Job requests' };

export default async function RequestsPage() {
  const user = await requireUser();
  const isManager = user.memberships.some((m) => m.role === 'client_manager');
  const supabase = await createClient();
  const { data } = await supabase.from('job_requests')
    .select('id, title, status, created_at, submitted_at, preferred_deadline, project_id, category:project_categories(name)')
    .order('created_at', { ascending: false });
  const drafts = (data ?? []).filter((r) => r.status === 'draft');
  const sent = (data ?? []).filter((r) => r.status !== 'draft');

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="Job requests" title="Your requests" description="Ask Red Cherry for new creative work, and follow up on requests you have sent."
        actions={isManager && <ButtonLink href="/requests/new">Submit new job request</ButtonLink>} />
      {!isManager && <p className="mb-6 text-sm text-ink-soft">New job requests are submitted by your organisation&apos;s Client Managers.</p>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-semibold">Drafts</h2>
          {drafts.length === 0 ? <EmptyState title="No drafts" /> : (
            <ul className="divide-y divide-line">{drafts.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/requests/${r.id}/edit?step=details`} className="min-w-0"><p className="truncate font-medium hover:text-cherry-800">{r.title}</p>
                  <p className="text-xs text-ink-faint">Started {formatDate(r.created_at)}</p></Link>
                <Link href={`/requests/${r.id}/edit?step=review`} className="text-sm font-medium text-cherry-700 hover:underline">Continue</Link>
              </li>))}</ul>
          )}
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">Submitted</h2>
          {sent.length === 0 ? <EmptyState title="Nothing submitted yet" /> : (
            <ul className="divide-y divide-line">{sent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                <Link href={`/requests/${r.id}`} className="min-w-0"><p className="truncate font-medium hover:text-cherry-800">{r.title}</p>
                  <p className="text-xs text-ink-faint">{r.category?.name ?? '—'} · sent {formatDate(r.submitted_at)}</p></Link>
                <RequestStatusBadge status={r.status} />
              </li>))}</ul>
          )}
        </Card>
      </div>
    </PortalFrame>
  );
}
