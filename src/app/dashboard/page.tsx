import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FileIcon } from '@/components/file-icon';
import { PortalFrame } from '@/components/portal-frame';
import { Badge, Card, CardTitle, EmptyState, Notice, PageHeader, Stat, StatusBadge, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { ACTIVE_STATUSES, CLIENT_ACTION_STATUSES, CLIENT_ACTION_TEXT, ROLE_LABELS, formatBytes, formatDate, formatDateTime, type ProjectStatus } from '@/lib/labels';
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

  // Every query runs AS THIS USER: RLS limits results to their organisation(s)
  // and, for contributors, their assigned projects — including all counts.
  const supabase = await createClient();
  const [projects, files, messages, permissions, requests, proofs, approvedPkgs, onboarding] = await Promise.all([
    supabase.from('projects').select('id, reference, title, status, agreed_completion_date, requested_completion_date, last_activity_at, category:project_categories(name)')
      .order('last_activity_at', { ascending: false }),
    supabase.from('project_files').select('id, original_filename, size_bytes, released_at, category, project:projects!inner(id, title)')
      .eq('status', 'available').eq('client_visible', true).not('project_id', 'is', null).neq('category', 'moodboard_image')
      .order('released_at', { ascending: false }).limit(6),
    supabase.from('project_messages').select('id, body, created_at, project:projects!inner(id, title), author:profiles!project_messages_author_id_fkey(is_admin)')
      .order('created_at', { ascending: false }).limit(5),
    supabase.from('artwork_approval_permissions').select('id, project_id, proof_package_id').eq('user_id', user.id).is('revoked_at', null),
    supabase.from('job_requests').select('id, title, status').in('status', ['submitted', 'under_review', 'awaiting_information']).order('submitted_at', { ascending: false }),
    // RLS: only published proofs on projects this person can see.
    supabase.from('proof_packages').select('id, title, proof_type, project_id, project:projects!inner(title), current:artwork_versions!proof_packages_current_version_fk(version_number, requested_review_date)')
      .eq('status', 'awaiting_client_review').order('updated_at', { ascending: false }),
    supabase.from('proof_packages').select('id, title, proof_type, project_id, launch_status, project:projects!inner(title), current:artwork_versions!proof_packages_current_version_fk(version_number), finals:package_final_files(file_id)')
      .eq('status', 'approved').order('updated_at', { ascending: false }).limit(8),
    supabase.from('organisation_onboarding_tasks').select('id, required, onboarding:organisation_onboarding!inner(name, completed_at)').eq('status', 'open').is('onboarding.completed_at', null),
  ]);
  const openTasks = onboarding.data ?? [];
  const toReview = proofs.data ?? [];

  const all = projects.data ?? [];
  const active = all.filter((p) => ACTIVE_STATUSES.includes(p.status as ProjectStatus));
  const attention = active.filter((p) => CLIENT_ACTION_STATUSES.includes(p.status as ProjectStatus));
  const completed = all.filter((p) => p.status === 'completed');
  const archived = all.filter((p) => p.status === 'archived');
  const infoNeeded = (requests.data ?? []).filter((r) => r.status === 'awaiting_information');
  const isManager = user.memberships.some((m) => m.role === 'client_manager');
  const orgNames = user.memberships.map((m) => m.organisation.name).join(' · ');

  return (
    <PortalFrame user={user}>
      {welcome && <div className="mb-6"><Notice tone="success">Welcome to Red Cherry Client Studio. Your account is ready.</Notice></div>}
      <PageHeader eyebrow={orgNames} title={`Kia ora${user.fullName ? `, ${user.fullName.split(' ')[0]}` : ''}`}
        description="Your projects, files and requests in one place."
        actions={isManager && <Link href="/requests/new" className={buttonStyles.primary}>Submit new job request</Link>} />

      <div className="mb-8 flex flex-wrap gap-2">
        {user.memberships.map((m) => <Badge key={m.id}>{m.organisation.name} · {ROLE_LABELS[m.role]}</Badge>)}
        {(permissions.data ?? []).length > 0 && <Badge tone="cherry">Designated artwork approver</Badge>}
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Active projects" value={active.length} href="/projects" />
        <Stat label="Needs your attention" value={attention.length + infoNeeded.length + toReview.length} hint="Proofs to review, or information requested" />
        <Stat label="Requests with Red Cherry" value={(requests.data ?? []).length} href="/requests" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Your actions</CardTitle>
          {attention.length + infoNeeded.length + toReview.length + openTasks.length === 0 ? <EmptyState title="You're all caught up">Nothing is waiting on you right now.</EmptyState> : (
            <ul className="divide-y divide-line">
              {toReview.map((k) => (
                <li key={k.id} data-testid="proof-to-review"><Link href={`/projects/${k.project_id}/proofs/${k.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-cherry-800">
                  <span><span className="block font-medium">{k.title} <span className="font-normal text-ink-soft">· {k.project.title}</span></span>
                    <span className="text-xs text-warn-700">{k.proof_type === 'concept_selection' ? 'Design concepts are ready — choose your preferred direction' : <>{k.proof_type === 'website_preview' ? 'Website preview' : 'Proof'} version {k.current?.version_number} is ready for your review{k.current?.requested_review_date ? ` — feedback requested by ${formatDate(k.current.requested_review_date)}` : ''}</>}</span></span>
                  <Badge tone="attention">{k.proof_type === 'concept_selection' ? 'Choose a direction' : (permissions.data ?? []).some((x) => (x.project_id === null || x.project_id === k.project_id) && (x.proof_package_id === null || x.proof_package_id === k.id)) ? 'Review & approve' : 'Review'}</Badge></Link></li>
              ))}
              {openTasks.length > 0 && (
                <li data-testid="onboarding-action"><Link href="/onboarding" className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-cherry-800">
                  <span><span className="block font-medium">Getting started with Red Cherry</span>
                    <span className="text-xs text-ink-soft">{openTasks.length} item{openTasks.length === 1 ? '' : 's'} left — optional, and never holds up your requests</span></span>
                  <Badge tone="muted">Set up</Badge></Link></li>
              )}
              {infoNeeded.map((r) => (
                <li key={r.id}><Link href={`/requests/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-cherry-800">
                  <span><span className="block font-medium">{r.title}</span><span className="text-xs text-warn-700">Red Cherry needs more information about this request</span></span>
                  <Badge tone="attention">Reply needed</Badge></Link></li>
              ))}
              {attention.map((p) => (
                <li key={p.id}><Link href={`/projects/${p.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-cherry-800">
                  <span><span className="block font-medium">{p.title}</span><span className="text-xs text-warn-700">{CLIENT_ACTION_TEXT[p.status as ProjectStatus]}</span></span>
                  <StatusBadge status={p.status} /></Link></li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardTitle>Recently added files</CardTitle>
          {(files.data ?? []).length === 0 ? <EmptyState title="No files yet" /> : (
            <ul className="space-y-3 text-sm">
              {files.data!.map((f) => (
                <li key={f.id} className="flex items-center gap-3">
                  <FileIcon filename={f.original_filename} fileId={f.id} className="h-8 w-8 text-[9px]" />
                  <span className="min-w-0"><a href={`/api/files/${f.id}/download`} className="block truncate font-medium hover:text-cherry-800">{f.original_filename}</a>
                    <span className="text-xs text-ink-faint">{f.project.title} · {formatBytes(f.size_bytes)} · {formatDate(f.released_at)}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle action={<Link href="/projects" className="text-sm text-cherry-700 hover:underline">All projects</Link>}>Active projects</CardTitle>
          {active.length === 0 ? <EmptyState title="No active projects" /> : (
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-ink-faint">
                  <tr><th className="px-2 py-2 font-medium">Project</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Last update</th><th className="px-2 py-2 font-medium">Due</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {active.map((p) => (
                    <tr key={p.id}>
                      <td className="px-2 py-3"><Link href={`/projects/${p.id}`} className="font-medium hover:text-cherry-800">{p.title}</Link>
                        <p className="text-xs text-ink-faint">{p.reference}{p.category ? ` · ${p.category.name}` : ''}</p>
                        {CLIENT_ACTION_TEXT[p.status as ProjectStatus] && <p className="text-xs font-medium text-warn-700">{CLIENT_ACTION_TEXT[p.status as ProjectStatus]}</p>}</td>
                      <td className="px-2 py-3"><StatusBadge status={p.status} /></td>
                      <td className="px-2 py-3 text-ink-soft">{formatDateTime(p.last_activity_at)}</td>
                      <td className="px-2 py-3 text-ink-soft">{p.agreed_completion_date ? formatDate(p.agreed_completion_date) : p.requested_completion_date ? `${formatDate(p.requested_completion_date)} (requested)` : '—'}</td>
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
                <li key={m.id}><Link href={`/projects/${m.project.id}#discussion`} className="hover:text-cherry-800">
                  <p className="text-xs text-ink-faint">{m.project.title} · {(m.author as { is_admin: boolean } | null)?.is_admin ? 'Red Cherry' : 'Your team'} · {formatDateTime(m.created_at)}</p>
                  <p className="line-clamp-2">{m.body}</p></Link></li>
              ))}
            </ul>
          )}
        </Card>

        {(approvedPkgs.data ?? []).length > 0 && (
          <Card className="lg:col-span-3">
            <CardTitle>Approved work and final files</CardTitle>
            <ul className="divide-y divide-line">
              {approvedPkgs.data!.map((k) => (
                <li key={k.id} data-testid="approved-proof"><Link href={`/projects/${k.project_id}/proofs/${k.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 hover:text-cherry-800">
                  <span><span className="block font-medium">{k.title} <span className="font-normal text-ink-soft">· {k.project.title}</span></span>
                    <span className="text-xs text-ink-faint">Version {k.current?.version_number} approved</span></span>
                  <span className="flex gap-1.5">
                    <Badge tone="success">Approved</Badge>
                    {(k.finals ?? []).length > 0 && <Badge>Final files ready</Badge>}
                    {k.proof_type === 'website_preview' && k.launch_status === 'launched' && <Badge>Live</Badge>}
                  </span></Link></li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="lg:col-span-2">
          <CardTitle>Completed projects</CardTitle>
          {completed.length === 0 ? <EmptyState title="No completed projects yet" /> : (
            <ul className="divide-y divide-line text-sm">{completed.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 py-2.5"><Link href={`/projects/${p.id}`} className="font-medium hover:text-cherry-800">{p.title}</Link><span className="text-ink-faint">{formatDate(p.last_activity_at)}</span></li>))}</ul>
          )}
        </Card>
        <Card>
          <CardTitle>Archived</CardTitle>
          {archived.length === 0 ? <p className="text-sm text-ink-soft">No archived projects.</p> : (
            <ul className="space-y-2 text-sm">{archived.map((p) => <li key={p.id}><Link href={`/projects/${p.id}`} className="text-ink-soft hover:text-cherry-800">{p.title}</Link></li>)}</ul>
          )}
        </Card>
      </div>
    </PortalFrame>
  );
}
