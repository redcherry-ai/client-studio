import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, CardTitle, EmptyState, PageHeader, StatusBadge, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { ROLE_LABELS, formatDate, formatDateTime, isPast } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';
import {
  changeRoleAction, resendInvitationAction, revokeApproverAction, revokeInvitationAction,
  setAccountStatusAction, setMembershipStatusAction,
} from '../../actions';
import { EditOrganisationForm, GrantApproverForm, InviteForm } from '../../forms';
import { OnboardingTasks } from '@/components/onboarding';
import { loadOnboarding, progress } from '@/lib/onboarding';
import { maxUploadMb } from '@/lib/uploads';
import { AssignOnboardingForm } from '../../onboarding/forms';
import { OrgRemindersForm } from '@/components/reminder-forms';

export const metadata: Metadata = { title: 'Client organisation' };

export default async function OrganisationPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const supabase = await createClient();

  const { data: org } = await supabase.from('organisations').select('id, name, slug, status, created_at, reminders_enabled, reminder_steps').eq('id', id).maybeSingle();
  if (!org) notFound();

  const [onboarding, { data: obTemplates }, { data: brandProfile }] = await Promise.all([
    loadOnboarding(supabase, id),
    supabase.from('onboarding_templates').select('id, name').is('archived_at', null).order('name'),
    supabase.from('brand_profiles').select('id').eq('organisation_id', id).is('archived_at', null).order('is_default', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const openOnboarding = onboarding.find((o) => !o.completed_at) ?? null;
  const [members, invitations, permissions, projects] = await Promise.all([
    supabase.from('organisation_memberships')
      .select('id, role, status, created_at, user:profiles!organisation_memberships_user_id_fkey!inner(id, email, full_name, status)')
      .eq('organisation_id', id).order('created_at'),
    supabase.from('invitations').select('id, email, role, created_at, expires_at, last_sent_at, send_count, accepted_at, revoked_at')
      .eq('organisation_id', id).order('created_at', { ascending: false }).limit(30),
    supabase.from('artwork_approval_permissions')
      .select('id, user_id, project_id, granted_at, project:projects(title, reference), grantee:profiles!artwork_approval_permissions_user_id_fkey(email, full_name)')
      .eq('organisation_id', id).is('revoked_at', null).order('granted_at'),
    supabase.from('projects').select('id, reference, title, status, agreed_completion_date').eq('organisation_id', id).order('created_at', { ascending: false }),
  ]);

  const openInvites = (invitations.data ?? []).filter((i) => !i.accepted_at && !i.revoked_at);
  const pastInvites = (invitations.data ?? []).filter((i) => i.accepted_at || i.revoked_at);
  const activeMembers = (members.data ?? []).filter((m) => m.status === 'active' && m.user.status === 'active');
  const approverIds = new Set((permissions.data ?? []).map((p) => p.user_id));

  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/organisations" className="text-ink-soft hover:text-cherry-800">← All clients</Link></p>
      <PageHeader eyebrow="Client organisation" title={org.name}
        description={<>Created {formatDate(org.created_at)} · {org.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Archived</Badge>}</>}
        actions={<Link href={`/admin/organisations/${org.id}/brand`} className={buttonStyles.secondary}>Brand Hub</Link>} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardTitle>People</CardTitle>
            {(members.data ?? []).length === 0 ? <EmptyState title="No members yet">Send an invitation to get started.</EmptyState> : (
              <ul className="divide-y divide-line">
                {members.data!.map((m) => {
                  const inactive = m.status !== 'active' || m.user.status !== 'active';
                  return (
                    <li key={m.id} className="space-y-3 py-4">
                      <div className="min-w-0">
                        <p className="font-medium">{m.user.full_name ?? m.user.email}
                          {approverIds.has(m.user.id) && <span className="ml-2"><Badge tone="cherry">Approver</Badge></span>}
                          {m.status !== 'active' && <span className="ml-2"><Badge tone="muted">Membership deactivated</Badge></span>}
                          {m.user.status !== 'active' && <span className="ml-2"><Badge tone="muted">Account deactivated</Badge></span>}
                        </p>
                        <p className="break-all text-xs text-ink-faint">{m.user.email} · joined {formatDate(m.created_at)}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                        <form action={changeRoleAction} className="flex items-center gap-2">
                          <input type="hidden" name="membershipId" value={m.id} />
                          <select name="role" defaultValue={m.role} aria-label={`Role for ${m.user.email}`} className="rounded-full border border-line bg-surface px-3 py-1.5 text-sm" disabled={inactive}>
                            <option value="client_manager">{ROLE_LABELS.client_manager}</option>
                            <option value="client_contributor">{ROLE_LABELS.client_contributor}</option>
                          </select>
                          {!inactive && <button className={buttonStyles.ghost}>Save</button>}
                        </form>
                        <form action={setMembershipStatusAction}>
                          <input type="hidden" name="membershipId" value={m.id} />
                          <input type="hidden" name="status" value={m.status === 'active' ? 'deactivated' : 'active'} />
                          <button className={buttonStyles.ghost} title="Removes access to this organisation only">
                            {m.status === 'active' ? 'Remove access' : 'Restore access'}
                          </button>
                        </form>
                        {m.user.id !== admin.id && (
                          <form action={setAccountStatusAction} className="sm:ml-auto">
                            <input type="hidden" name="userId" value={m.user.id} />
                            <input type="hidden" name="status" value={m.user.status === 'active' ? 'deactivated' : 'active'} />
                            <button className={`${buttonStyles.danger} px-4 py-1.5`} title="Blocks sign-in and all access to every organisation">
                              {m.user.status === 'active' ? 'Deactivate account' : 'Reactivate account'}
                            </button>
                          </form>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card>
            <CardTitle>Invitations</CardTitle>
            {openInvites.length === 0 ? <EmptyState title="No open invitations" /> : (
              <ul className="divide-y divide-line">
                {openInvites.map((i) => {
                  const expired = isPast(i.expires_at);
                  return (
                    <li key={i.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-medium">{i.email} <span className="ml-1"><Badge>{ROLE_LABELS[i.role]}</Badge></span></p>
                        <p className="text-xs text-ink-faint">
                          {i.send_count === 0 ? 'Email queued' : `Sent ${formatDateTime(i.last_sent_at)}`} · {expired ? <span className="text-cherry-700">expired</span> : `expires ${formatDate(i.expires_at)}`}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <form action={resendInvitationAction}><input type="hidden" name="invitationId" value={i.id} /><button className={buttonStyles.secondary}>Resend</button></form>
                        <form action={revokeInvitationAction}><input type="hidden" name="invitationId" value={i.id} /><button className={buttonStyles.danger}>Revoke</button></form>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {pastInvites.length > 0 && (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-ink-soft">Invitation history ({pastInvites.length})</summary>
                <ul className="mt-3 space-y-1.5 text-ink-soft">
                  {pastInvites.map((i) => <li key={i.id}>{i.email} — {i.accepted_at ? `accepted ${formatDate(i.accepted_at)}` : `revoked ${formatDate(i.revoked_at)}`}</li>)}
                </ul>
              </details>
            )}
          </Card>

          <Card>
            <CardTitle>Designated artwork approvers</CardTitle>
            <p className="mb-4 text-sm text-ink-soft">Only these people can formally approve artwork. Being a Client Manager does not grant approval authority.</p>
            {(permissions.data ?? []).length === 0 ? <EmptyState title="No approvers yet" /> : (
              <ul className="divide-y divide-line">
                {permissions.data!.map((p) => (
                  <li key={p.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{p.grantee?.full_name ?? p.grantee?.email}</p>
                      <p className="text-xs text-ink-faint">{p.project ? `Only ${p.project.title} (${p.project.reference})` : 'All projects'} · granted {formatDate(p.granted_at)}</p>
                    </div>
                    <form action={revokeApproverAction} className="flex gap-2">
                      <input type="hidden" name="permissionId" value={p.id} />
                      <input name="reason" placeholder="Reason (optional)" aria-label="Reason for revoking" className="w-40 rounded-full border border-line px-3 py-1.5 text-sm" />
                      <button className={buttonStyles.danger}>Revoke</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card id="reminders">
            <CardTitle>Review reminders</CardTitle>
            <p className="mb-3 text-sm text-ink-soft">When a proof has a review date, its reviewers get a reminder on these days until they respond. Designated approvers are asked to approve; others to give feedback. You can change or pause this for a single proof.</p>
            <OrgRemindersForm orgId={org.id} enabled={org.reminders_enabled} steps={org.reminder_steps as number[]} />
          </Card>

          <Card id="onboarding" data-testid="admin-onboarding">
            <CardTitle action={onboarding[0] ? <span className="text-sm text-ink-soft">{progress(onboarding[0]).done} of {progress(onboarding[0]).total} done</span> : undefined}>Getting-started checklist</CardTitle>
            {onboarding.length === 0 ? <p className="text-sm text-ink-soft">No checklist given yet. It is optional and never blocks job requests.</p> : (
              <>
                <p className="mb-2 text-sm text-ink-soft">{onboarding[0].name}{onboarding[0].completed_at ? ` · completed ${formatDateTime(onboarding[0].completed_at)}` : ''}. You can tick items on the client’s behalf (for example after a phone call).</p>
                <OnboardingTasks tasks={onboarding[0].tasks} canEdit profileId={brandProfile?.id ?? null} maxMb={maxUploadMb()} />
              </>
            )}
            {!openOnboarding && <div className="mt-4"><AssignOnboardingForm orgId={org.id} templates={obTemplates ?? []} /></div>}
          </Card>

          <Card>
            <CardTitle>Projects</CardTitle>
            {(projects.data ?? []).length === 0 ? <EmptyState title="No projects yet">Project creation and job requests open in Stage 2.</EmptyState> : (
              <ul className="divide-y divide-line text-sm">
                {projects.data!.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span><span className="font-medium">{p.title}</span> <span className="text-ink-faint">· {p.reference}</span></span>
                    <StatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card><CardTitle>Invite someone</CardTitle><InviteForm organisationId={org.id} /></Card>
          <Card>
            <CardTitle>Grant approval authority</CardTitle>
            <GrantApproverForm
              organisationId={org.id}
              members={activeMembers.map((m) => ({ userId: m.user.id, label: `${m.user.full_name ?? m.user.email} (${ROLE_LABELS[m.role]})` }))}
              projects={(projects.data ?? []).map((p) => ({ id: p.id, label: `${p.title} (${p.reference})` }))}
            />
          </Card>
          <Card><CardTitle>Organisation settings</CardTitle><EditOrganisationForm org={org} /></Card>
        </div>
      </div>
    </>
  );
}
