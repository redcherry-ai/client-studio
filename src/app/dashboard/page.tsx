import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PortalFrame } from '@/components/portal-frame';
import { Badge, Card, CardTitle, EmptyState, Notice, PageHeader, Stat, StatusBadge, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { ACTIVE_STATUSES, CLIENT_ACTION_STATUSES, ROLE_LABELS, formatDate, formatDateTime, type ProjectStatus } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function ClientDashboard({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const user = await requireUser();
  if (user.isAdmin) redirect('/admin');
  const { welcome } = await searchParams;

  if (user.memberships.length === 0) {
    return (
      <PortalFrame user={user}>
        <PageHeader title="Welcome" />
        <Notice>Your account is not currently linked to an active client organisation. Please contact Red Cherry.</Notice>
      </PortalFrame>
    );
  }

  // Every query below runs AS THIS USER: Row Level Security limits results to
  // their organisation(s) and, for contributors, their assigned projects.
  const supabase = await createClient();
  const [projects, artwork, approvals, messages, permissions, approvalCount] = await Promise.all([
    supabase.from('projects').select('id, reference, title, status, agreed_completion_date, updated_at, organisation_id').order('updated_at', { ascending: false }),
    supabase.from('artwork_versions').select('id, version_number, published_at, project:projects!inner(title, reference)')
      .eq('status', 'published').order('published_at', { ascending: false }).limit(5),
    supabase.from('artwork_approvals').select('id, project_title, version_number, artwork_filename, approved_at')
      .order('approved_at', { ascending: false }).limit(5),
    supabase.from('project_messages').select('id, body, created_at, project:projects!inner(title)')
      .order('created_at', { ascending: false }).limit(5),
    supabase.from('artwork_approval_permissions').select('id, organisation_id, project_id').eq('user_id', user.id).is('revoked_at', null),
    supabase.from('artwork_approvals').select('*', { count: 'exact', head: true }),
  ]);

  const all = projects.data ?? [];
  const active = all.filter((p) => ACTIVE_STATUSES.includes(p.status as ProjectStatus));
  const attention = all.filter((p) => CLIENT_ACTION_STATUSES.includes(p.status as ProjectStatus));
  const isManager = user.memberships.some((m) => m.role === 'client_manager');
  const orgNames = user.memberships.map((m) => m.organisation.name).join(' · ');

  return (
    <PortalFrame user={user}>
      {welcome && <div className="mb-6"><Notice tone="success">Welcome to Red Cherry Client Studio. Your account is ready.</Notice></div>}
      <PageHeader
        eyebrow={orgNames}
        title={`Kia ora${user.fullName ? `, ${user.fullName.split(' ')[0]}` : ''}`}
        description="Your projects, proofs and approvals in one place."
        actions={isManager && (
          <span className="flex flex-col items-end gap-1">
            <button type="button" disabled className={buttonStyles.primary} title="Job requests open in the next release">New job request</button>
            <span className="text-xs text-ink-faint">Opens in the next release</span>
          </span>
        )}
      />

      <div className="mb-8 flex flex-wrap gap-2">
        {user.memberships.map((m) => <Badge key={m.id}>{m.organisation.name} · {ROLE_LABELS[m.role]}</Badge>)}
        {(permissions.data ?? []).length > 0 && <Badge tone="cherry">Designated artwork approver</Badge>}
      </div>

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <Stat label="Active projects" value={active.length} />
        <Stat label="Needs your attention" value={attention.length} hint="Feedback or approval requested" />
        <Stat label="Approved artwork" value={approvalCount.count ?? 0} hint="Formal approvals recorded" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Work requiring your attention</CardTitle>
          {attention.length === 0 ? <EmptyState title="You're all caught up">Nothing is waiting on you right now.</EmptyState> : (
            <ul className="divide-y divide-line">
              {attention.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div><p className="font-medium">{p.title}</p><p className="text-xs text-ink-faint">{p.reference}</p></div>
                  <StatusBadge status={p.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>Recent artwork</CardTitle>
          {(artwork.data ?? []).length === 0 ? <EmptyState title="No proofs yet" /> : (
            <ul className="space-y-3 text-sm">
              {artwork.data!.map((a) => (
                <li key={a.id}><p className="font-medium">{a.project.title}</p>
                  <p className="text-xs text-ink-faint">Version {a.version_number} · {formatDate(a.published_at)}</p></li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Active projects</CardTitle>
          {active.length === 0 ? <EmptyState title="No active projects" /> : (
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-ink-faint">
                  <tr><th className="px-2 py-2 font-medium">Project</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Deadline</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {active.map((p) => (
                    <tr key={p.id}>
                      <td className="px-2 py-3"><p className="font-medium">{p.title}</p><p className="text-xs text-ink-faint">{p.reference}</p></td>
                      <td className="px-2 py-3"><StatusBadge status={p.status} /></td>
                      <td className="px-2 py-3 text-ink-soft">{formatDate(p.agreed_completion_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardTitle>Discussion updates</CardTitle>
          {(messages.data ?? []).length === 0 ? <EmptyState title="No messages yet" /> : (
            <ul className="space-y-3 text-sm">
              {messages.data!.map((m) => (
                <li key={m.id}><p className="text-xs text-ink-faint">{m.project.title} · {formatDateTime(m.created_at)}</p>
                  <p className="line-clamp-2">{m.body}</p></li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-3">
          <CardTitle>Approved files</CardTitle>
          {(approvals.data ?? []).length === 0 ? <EmptyState title="No approvals recorded yet" /> : (
            <ul className="divide-y divide-line text-sm">
              {approvals.data!.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 py-3">
                  <span><strong>{a.project_title}</strong> — {a.artwork_filename} (v{a.version_number})</span>
                  <span className="text-ink-faint">Approved {formatDateTime(a.approved_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </PortalFrame>
  );
}
