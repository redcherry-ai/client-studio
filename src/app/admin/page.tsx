import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardTitle, EmptyState, Notice, PageHeader, SelectField, Stat, StatusBadge, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { ACTIVE_STATUSES, PROJECT_STATUS_LABELS, formatDate, formatDateTime, isoDaysAgo } from '@/lib/labels';
import { activityText } from '@/lib/projects';
import { loadAdminActions } from '@/lib/action-centre';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Administrator dashboard' };

const STATUS_KEYS = Object.keys(PROJECT_STATUS_LABELS);

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ org?: string; status?: string; q?: string }> }) {
  const me = await requireAdmin();
  const { org, status, q } = await searchParams;
  const supabase = await createClient();
  const actionsP = loadAdminActions(supabase, me.id);
  const count = { count: 'exact' as const, head: true };
  const since = isoDaysAgo(30);

  let projectQuery = supabase.from('projects')
    .select('id, reference, title, status, agreed_completion_date, updated_at, organisation:organisations!inner(id, name)')
    .order('updated_at', { ascending: false }).limit(50);
  if (org) projectQuery = projectQuery.eq('organisation_id', org);
  if (status && STATUS_KEYS.includes(status)) projectQuery = projectQuery.eq('status', status as never);
  if (q) projectQuery = projectQuery.or(`title.ilike.%${q.replace(/[%,()*]/g, '')}%,reference.ilike.%${q.replace(/[%,()*]/g, '')}%`);

  const [newRequests, active, awaitingReview, changes, approved, openInvites, failedEmail, orgs, projects, feedback, files, recent, openFeedback, approvedPkgs, sentFinal, readyLaunch, draftPkgs, internalOnly] = await Promise.all([
    supabase.from('job_requests').select('*', count).in('status', ['submitted', 'under_review']),
    supabase.from('projects').select('*', count).in('status', ACTIVE_STATUSES),
    supabase.from('proof_packages').select('*', count).eq('status', 'awaiting_client_review'),
    supabase.from('proof_packages').select('*', count).eq('status', 'changes_requested'),
    supabase.from('artwork_approvals').select('*', count).in('approval_type', ['client', 'client_recorded']).gte('approved_at', since),
    supabase.from('invitations').select('*', count).is('accepted_at', null).is('revoked_at', null),
    supabase.from('notification_outbox').select('*', count).in('status', ['failed', 'dead']),
    supabase.from('organisations').select('id, name').order('name'),
    projectQuery,
    supabase.from('artwork_feedback').select('id, kind, body, created_at, project:projects!inner(title)').order('created_at', { ascending: false }).limit(5),
    supabase.from('project_files').select('id, original_filename, category, status, created_at, organisation:organisations!inner(name)')
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(5),
    supabase.from('activity_events').select('id, event_type, metadata, created_at, project:projects(id, title)')
      .not('project_id', 'is', null).in('event_type', ['project.created', 'job_request.accepted', 'project.status_changed', 'file.added', 'file.shared', 'moodboard.revised', 'artwork.approved', 'artwork.approval_recorded', 'proof.published', 'feedback.submitted', 'proof.final_files', 'website.launch_status'])
      .order('created_at', { ascending: false }).limit(8),
    supabase.from('artwork_feedback').select('*', count).in('status', ['submitted', 'acknowledged', 'in_progress']),
    supabase.from('proof_packages').select('id, proof_type, launch_status').eq('status', 'approved'),
    supabase.from('package_final_files').select('proof_package_id'),
    supabase.from('proof_packages').select('*', count).eq('launch_status', 'ready_for_launch'),
    supabase.from('proof_packages').select('*', count).eq('status', 'draft'),
    // Internally approved by Red Cherry but still awaiting the client's sign-off.
    supabase.from('artwork_approvals').select('artwork_version_id, version:artwork_versions!artwork_approvals_artwork_version_id_organisation_id_fkey!inner(status, review_status)').eq('approval_type', 'internal').eq('version.status', 'published').neq('version.review_status', 'approved'),
  ]);
  const actionCount = (await actionsP).length;
  const sentPkgs = new Set((sentFinal.data ?? []).map((f) => f.proof_package_id));
  const awaitingFinal = (approvedPkgs.data ?? []).filter((p) => p.proof_type === 'artwork' && !sentPkgs.has(p.id)).length;
  const websitesToLaunch = (approvedPkgs.data ?? []).filter((p) => p.proof_type === 'website_preview' && p.launch_status === 'not_ready').length + (readyLaunch.count ?? 0);

  return (
    <>
      <PageHeader eyebrow="Red Cherry" title="Studio overview" description="Requests, reviews and approvals across every client."
        actions={<><Link href="/admin/actions" className={buttonStyles.primary}>Action Centre{actionCount ? ` (${actionCount})` : ''}</Link>
          <Link href="/admin/organisations" className={buttonStyles.secondary}>Manage clients</Link></>} />

      {(failedEmail.count ?? 0) > 0 && (
        <div className="mb-6"><Notice tone="error">
          {failedEmail.count} email notification(s) could not be delivered. <Link href="/admin/notifications?status=problem" className="font-medium underline">Review email delivery</Link>
        </Notice></div>
      )}

      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="New job requests" value={newRequests.count ?? 0} href="/admin/requests" hint="Submitted or under review" />
        <Stat label="Active projects" value={active.count ?? 0} href="/admin/projects" />
        <Stat label="Proofs not yet published" value={draftPkgs.count ?? 0} href="/admin/proofs?status=draft" />
        <Stat label="Proofs awaiting client review" value={awaitingReview.count ?? 0} href="/admin/proofs?status=awaiting_client_review" />
        <Stat label="Proofs with changes requested" value={changes.count ?? 0} href="/admin/proofs?status=changes_requested" hint="Waiting on Red Cherry" />
        <Stat label="Unresolved feedback" value={openFeedback.count ?? 0} href="/admin/feedback" />
        <Stat label="Approved — final files to send" value={awaitingFinal} href="/admin/proofs?status=approved&type=artwork" />
        <Stat label="Websites to launch" value={websitesToLaunch} href="/admin/proofs?type=website_preview" />
        <Stat label="Client-approved" value={approved.count ?? 0} hint="Last 30 days" href="/admin/proofs?status=approved" />
        <Stat label="Internally approved" value={(internalOnly.data ?? []).length} hint="Awaiting client sign-off" href="/admin/proofs?approval=internal" />
        <Stat label="Open invitations" value={openInvites.count ?? 0} href="/admin/organisations" />
        <Stat label="Email problems" value={failedEmail.count ?? 0} href="/admin/notifications?status=problem" />
      </div>

      <Card className="mb-6">
        <CardTitle>Projects</CardTitle>
        <form className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end" method="get">
          <div>
            <label htmlFor="q" className="mb-1.5 block text-sm font-medium">Project</label>
            <input id="q" name="q" defaultValue={q} placeholder="Title or reference" className="block w-full rounded-xl border border-line px-3.5 py-2.5 text-sm" />
          </div>
          <SelectField label="Client" name="org" defaultValue={org ?? ''}>
            <option value="">All clients</option>
            {(orgs.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Status" name="status" defaultValue={status ?? ''}>
            <option value="">Any status</option>
            {STATUS_KEYS.map((s) => <option key={s} value={s}>{PROJECT_STATUS_LABELS[s as keyof typeof PROJECT_STATUS_LABELS]}</option>)}
          </SelectField>
          <button className={buttonStyles.secondary}>Filter</button>
        </form>
        {(projects.data ?? []).length === 0 ? <EmptyState title="No projects match">Project creation opens in Stage 2.</EmptyState> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr><th className="px-2 py-2 font-medium">Project</th><th className="px-2 py-2 font-medium">Client</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Deadline</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.data!.map((p) => (
                  <tr key={p.id}>
                    <td className="px-2 py-3"><Link href={`/admin/projects/${p.id}`} className="font-medium hover:text-cherry-800">{p.title}</Link><p className="text-xs text-ink-faint">{p.reference}</p></td>
                    <td className="px-2 py-3"><Link className="hover:text-cherry-800" href={`/admin/organisations/${p.organisation.id}`}>{p.organisation.name}</Link></td>
                    <td className="px-2 py-3"><StatusBadge status={p.status} /></td>
                    <td className="px-2 py-3 text-ink-soft">{formatDate(p.agreed_completion_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/admin/projects" className="text-sm text-cherry-700 hover:underline">Outstanding work</Link>}>Recent activity</CardTitle>
          {(recent.data ?? []).length === 0 ? <EmptyState title="No activity yet" /> : (
            <ul className="divide-y divide-line text-sm">{recent.data!.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                <span><Link href={`/admin/projects/${e.project?.id}`} className="font-medium hover:text-cherry-800">{e.project?.title}</Link>
                  <span className="text-ink-soft"> — {activityText(e.event_type, e.metadata)}</span></span>
                <span className="text-xs text-ink-faint">{formatDateTime(e.created_at)}</span>
              </li>))}</ul>
          )}
        </Card>
        <Card>
          <CardTitle>Recently submitted feedback</CardTitle>
          {(feedback.data ?? []).length === 0 ? <EmptyState title="No feedback yet" /> : (
            <ul className="space-y-3 text-sm">{feedback.data!.map((f) => (
              <li key={f.id}><p className="text-xs text-ink-faint">{f.project.title} · {formatDateTime(f.created_at)} · {f.kind === 'change_request' ? 'Change request' : 'Comment'}</p>
                <p className="line-clamp-2">{f.body ?? 'Annotated file attached'}</p></li>
            ))}</ul>
          )}
        </Card>
        <Card>
          <CardTitle>Recent uploaded files</CardTitle>
          {(files.data ?? []).length === 0 ? <EmptyState title="No files yet" /> : (
            <ul className="space-y-3 text-sm">{files.data!.map((f) => (
              <li key={f.id} className="flex justify-between gap-3"><span className="truncate">{f.original_filename}<span className="block text-xs text-ink-faint">{f.organisation.name} · {f.category.replace('_', ' ')}</span></span>
                <span className="shrink-0 text-xs text-ink-faint">{f.status}</span></li>
            ))}</ul>
          )}
        </Card>
      </div>
    </>
  );
}
