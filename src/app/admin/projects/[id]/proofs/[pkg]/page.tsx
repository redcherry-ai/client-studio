import type { Metadata } from 'next';
import Link from 'next/link';
import { loadChecklistVersion } from '@/lib/checklists';
import { notFound } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { ApprovalRecords, FeedbackList, FinalFilesList, ProofStatusBadge, VersionHistory } from '@/components/proofs';
import { Badge, Card, CardTitle, Notice, PageHeader, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { ROLE_LABELS, formatDate, formatDateTime } from '@/lib/labels';
import { currentOf, draftOf, loadApprovals, loadDeclaration, loadFeedback, loadFinalFiles, loadPackage, loadPreviews, nextNumber } from '@/lib/proofs';
import { PreviewThumbnails } from '@/components/compare';
import { maxUploadMb } from '@/lib/uploads';
import { PromoteFileForm } from '@/components/brand-hub-client';
import { BriefAnswersView } from '@/components/brief-answers';
import type { BriefField } from '@/lib/brief';
import { createClient } from '@/lib/supabase/server';
import { OUTCOME_LABELS, describeSteps, loadReminders } from '@/lib/reminders';
import { ProofRemindersForm, SendReminderButton } from '@/components/reminder-forms';
import { archiveWebsitePageAction, discardDraftAction, revokeApproverAction, startDraftAction } from '../actions';
import { AdminConceptMain } from './concept-main';
import {
  DraftDetailsForm, DraftFiles, FeedbackStatusButtons, FinalFilesForm, GrantApproverForm, InternalApprovalForm, LaunchChecklist, ProofChecklistsForm, LaunchStatusForm, RecordApprovalForm, PublishForm, ReviewersForm, StagingCredentialsForm, WebsitePageForm,
} from '../forms';

export const metadata: Metadata = { title: 'Proof' };

export default async function AdminProofPage({ params, searchParams }: { params: Promise<{ id: string; pkg: string }>; searchParams: Promise<{ published?: string; done?: string }> }) {
  const me = await requireAdmin();
  const { id, pkg: pkgId } = await params;
  const sp = await searchParams;
  const published = Number(sp.published) || null;
  const done = sp.done === 'recorded' ? 'Client approval recorded. The client has been sent a confirmation.' : sp.done === 'internal' ? 'Red Cherry approval recorded.' : sp.done === 'final' ? 'Final files sent. The client team has been emailed.' : sp.done === 'concepts' ? 'Concepts published. The client team has been emailed.' : null;
  const supabase = await createClient();
  const pkg = await loadPackage(supabase, pkgId);
  if (!pkg || pkg.project_id !== id) notFound();
  const website = pkg.proof_type === 'website_preview';
  const concept = pkg.proof_type === 'concept_selection';

  const feedbackP = loadFeedback(supabase, pkgId);
  const approvalsP = loadApprovals(supabase, pkgId);
  const declP = loadDeclaration(supabase, website ? 'website_internal' : 'internal');
  const finalP = loadFinalFiles(supabase, pkgId);
  const deliverablesP = supabase.from('project_files').select('id, original_filename, size_bytes, status').eq('project_id', id).eq('category', 'deliverable').neq('status', 'deleted').order('created_at');
  const sentP = supabase.from('package_final_files').select('file_id, package:proof_packages!inner(project_id)').eq('package.project_id', id);
  const brandsP = supabase.from('brand_profiles').select('id, name').eq('organisation_id', pkg.organisation_id).is('archived_at', null).order('is_default', { ascending: false });
  const meP = supabase.from('profiles').select('can_approve_internally').eq('id', me.id).single();
  const [{ data: project }, { data: members }, { data: assigned }, { data: reviewers }, { data: perms }, { data: pages }, { data: checks }] = await Promise.all([
    supabase.from('projects').select('id, title, reference, category_id, client_signoff_required, organisation:organisations!inner(id, name), source:job_requests!projects_source_request_fk(id, title, submitted_at, submitted_snapshot), board:project_moodboards(id, status, last_revised_at, revisions:moodboard_revisions(id, summary, created_at))').eq('id', id).single(),
    supabase.from('organisation_memberships').select('user_id, role, user:profiles!organisation_memberships_user_id_fkey!inner(full_name, email, status)')
      .eq('organisation_id', pkg.organisation_id).eq('status', 'active'),
    supabase.from('project_memberships').select('user_id').eq('project_id', id),
    supabase.from('proof_package_reviewers').select('user_id').eq('proof_package_id', pkgId),
    supabase.from('artwork_approval_permissions').select('id, user_id, project_id, proof_package_id, user:profiles!artwork_approval_permissions_user_id_fkey(full_name, email)')
      .eq('organisation_id', pkg.organisation_id).is('revoked_at', null),
    website ? supabase.from('website_pages').select('id, title, path').eq('proof_package_id', pkgId).is('archived_at', null).order('sort_order') : Promise.resolve({ data: [] as { id: string; title: string; path: string }[] }),
    website ? supabase.from('website_launch_checks').select('id, label, is_done').eq('proof_package_id', pkgId).order('sort_order') : Promise.resolve({ data: [] as { id: string; label: string; is_done: boolean }[] }),
  ]);
  if (!project) notFound();
  const feedback = await feedbackP;
  const [approvals, internalDecl, { data: myProfile }, finalFiles, { data: deliverables }, { data: sent }, { data: brands }] = await Promise.all([approvalsP, declP, meP, finalP, deliverablesP, sentP, brandsP]);
  const reminders = concept ? null : await loadReminders(supabase, pkgId, pkg.organisation_id);
  const sentIds = new Set((sent ?? []).map((x) => x.file_id));
  const unsent = (deliverables ?? []).filter((f) => !sentIds.has(f.id) && f.status !== 'rejected')
    .map((f) => ({ id: f.id, name: f.original_filename, size: f.size_bytes, status: f.status }));
  const current = currentOf(pkg);
  const previews = current && !website && !concept ? await loadPreviews(supabase, current.files.map((f) => f.file_id)) : null;
  const [internalChecklist, { data: checklistOptions }, { data: categoryDefaults }] = await Promise.all([
    loadChecklistVersion(supabase, current?.internal_checklist_version_id),
    supabase.from('approval_checklist_templates').select('id, name, audience').eq('status', 'published').order('name'),
    supabase.from('approval_checklist_category_defaults').select('audience, template:approval_checklist_templates!inner(name, status)').eq('category_id', project.category_id ?? '00000000-0000-0000-0000-000000000000'),
  ]);
  const defaultName = (aud: string) => (categoryDefaults ?? []).find((d) => d.audience === aud && d.template?.status === 'published')?.template?.name ?? null;
  const clientSignedOff = current ? approvals.some((a) => a.artwork_version_id === current.id && a.approval_type !== 'internal') : false;
  const internalDone = current ? approvals.some((a) => a.artwork_version_id === current.id && a.approval_type === 'internal') : false;
  const openChange = current ? feedback.some((f) => f.artwork_version_id === current.id && f.kind === 'change_request' && ['submitted', 'acknowledged', 'in_progress'].includes(f.status)) : false;
  const launchStatus = pkg.launch_status ?? 'not_ready';
  const approvedVersions = new Set(pkg.versions.filter((v) => v.review_status === 'approved').map((v) => v.id));
  const approvable = current && current.status === 'published' && pkg.status !== 'archived';

  const assignedIds = new Set((assigned ?? []).map((a) => a.user_id));
  // Everyone who can see this project: the organisation's managers + assigned contributors.
  const people = (members ?? [])
    .filter((m) => m.user.status === 'active' && (m.role === 'client_manager' || assignedIds.has(m.user_id)))
    .map((m) => ({ id: m.user_id, name: m.user.full_name ?? m.user.email, role: ROLE_LABELS[m.role as keyof typeof ROLE_LABELS] }));
  const approvers = (perms ?? []).filter((p) => (p.project_id === null || p.project_id === id) && (p.proof_package_id === null || p.proof_package_id === pkgId));
  const approverIds = new Set(approvers.map((a) => a.user_id));
  const scope = (p: { project_id: string | null; proof_package_id: string | null }) => (p.proof_package_id ? 'this proof only' : p.project_id ? 'this project' : 'all projects');

  const draft = draftOf(pkg);
  const draftFiles = (draft?.files ?? []).map((f) => ({
    file_id: f.file_id, file_role: f.file_role, name: f.file?.original_filename ?? f.original_filename ?? 'file',
    size: f.file?.size_bytes ?? f.size_bytes ?? 0, status: f.file?.status ?? 'quarantined',
  }));
  const notReady = draftFiles.some((f) => f.status !== 'available');
  const reason = !draft ? undefined
    : website && (!draft.preview_url || !draft.deployment_ref) ? 'Save the preview URL and deployment reference first.'
    : !website && !draftFiles.some((f) => f.file_role === 'artwork') ? 'Add at least one artwork file.'
    : notReady ? 'Waiting for the security check on every file. Refresh in a moment.'
    : undefined;
  const maxMb = maxUploadMb();
  const n = nextNumber(pkg);

  return (
    <>
      <p className="mb-4 text-sm"><Link href={`/admin/projects/${id}#proofs`} className="text-ink-soft hover:text-cherry-800">← {project.title}</Link></p>
      <PageHeader eyebrow={`${project.organisation.name} · ${project.reference} · ${website ? 'Website preview' : concept ? 'Design concepts' : 'Artwork proof'}`} title={pkg.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><ProofStatusBadge status={pkg.status} />
          {website && pkg.website_name && <Badge>{pkg.website_name}</Badge>}
          {website && pkg.staging_origin && <span className="text-sm text-ink-soft">Staging: {pkg.staging_origin}</span>}</span>} />
      {done && <div className="mb-6"><Notice tone="success">{done}</Notice></div>}
      {published && <div className="mb-6"><Notice tone="success">Version {published} published. The client has been emailed.</Notice></div>}
      {pkg.developed_from && <p className="-mt-4 mb-4 text-sm text-ink-soft">Developed from <Link href={`/admin/projects/${id}/proofs/${pkg.developed_from.proof_package_id}`} className="text-cherry-700 hover:underline">Concept {pkg.developed_from.label} — {pkg.developed_from.title}</Link></p>}
      {pkg.description && <p className="-mt-4 mb-6 max-w-3xl whitespace-pre-wrap text-sm text-ink-soft">{pkg.description}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        {concept ? <AdminConceptMain supabase={supabase} projectId={id} pkgId={pkgId} /> : (
        <div className="space-y-6">
          <Card id="draft" className="border-cherry-700/20">
            <CardTitle action={draft && <form action={discardDraftAction.bind(null, id, pkgId, draft.id)}><button className={`${buttonStyles.ghost} px-2 py-1 text-xs`}>Discard draft</button></form>}>
              {draft ? `Draft of version ${n}` : 'Next version'} <Badge tone="muted">Not visible to the client</Badge>
            </CardTitle>
            {!draft ? (
              <form action={startDraftAction.bind(null, id, pkgId)} className="space-y-2">
                <p className="text-sm text-ink-soft">{pkg.versions.length ? `Start version ${n} when the revised ${website ? 'preview' : 'artwork'} is ready.` : `Start version 1 to add ${website ? 'the preview link' : 'files'}.`}</p>
                <button className={buttonStyles.primary}>Start version {n}</button>
              </form>
            ) : (
              <div className="space-y-6">
                <DraftDetailsForm projectId={id} pkgId={pkgId} website={website} initial={draft} earlier={currentOf(pkg)?.version_number ?? null} />
                {currentOf(pkg) && (
                  <p className="text-sm"><Link href={`/admin/projects/${id}/proofs/${pkgId}/compare?a=${currentOf(pkg)!.id}&b=${draft.id}`} className="font-medium text-cherry-700 hover:underline">Compare this draft with version {currentOf(pkg)!.version_number} →</Link></p>
                )}
                <div>
                  <h3 className="mb-2 text-sm font-semibold">{website ? 'Screenshots and supporting files (optional)' : 'Files'}</h3>
                  <DraftFiles projectId={id} pkgId={pkgId} versionId={draft.id} website={website} files={draftFiles} maxMb={maxMb} />
                </div>
                <details className="rounded-xl border border-line p-3" data-testid="proof-checklists">
                  <summary className="cursor-pointer text-sm font-semibold">Approval checklists</summary>
                  <div className="mt-3"><ProofChecklistsForm projectId={id} pkgId={pkgId} client={pkg.client_checklist_template_id ?? null} internal={pkg.internal_checklist_template_id ?? null}
                    options={checklistOptions ?? []} defaults={{ client: defaultName('client'), internal: defaultName('internal') }} /></div>
                </details>
                <PublishForm projectId={id} pkgId={pkgId} versionId={draft.id} idempotencyKey={randomUUID()} nextNumber={n} ready={!reason} reason={reason} />
              </div>
            )}
          </Card>

          {current && previews && (
            <Card id="current-preview" data-testid="admin-current-preview">
              <CardTitle>Version {current.version_number} as the client sees it</CardTitle>
              <PreviewThumbnails files={current.files} previews={previews} />
            </Card>
          )}

          <Card id="approvals">
            <CardTitle>Approvals {!project.client_signoff_required && <Badge tone="muted">Client sign-off not required</Badge>}</CardTitle>
            <ApprovalRecords approvals={approvals} website={website} />
            {approvable && openChange && (!clientSignedOff || !internalDone) && <p className="mt-3 text-sm text-ink-soft">Version {current!.version_number} has an open change request, so it can’t be approved until that is resolved.</p>}
            {approvable && !openChange && !clientSignedOff && (
              <details className="mt-4 rounded-2xl border border-line bg-paper/50 p-4">
                <summary className="cursor-pointer text-sm font-semibold">Record a client approval received outside the portal</summary>
                <div className="mt-3"><RecordApprovalForm projectId={id} pkgId={pkgId} versionId={current!.id} versionNumber={current!.version_number ?? 1} idempotencyKey={randomUUID()} /></div>
              </details>
            )}
            {approvable && !openChange && !internalDone && myProfile?.can_approve_internally && internalDecl && (
              <details className="mt-3 rounded-2xl border border-line bg-paper/50 p-4">
                <summary className="cursor-pointer text-sm font-semibold">Approve for Red Cherry</summary>
                <div className="mt-3"><InternalApprovalForm projectId={id} pkgId={pkgId} versionId={current!.id} versionNumber={current!.version_number ?? 1}
                  declaration={internalDecl} idempotencyKey={randomUUID()} completes={!project.client_signoff_required}
                  summary={{ organisation: project.organisation.name, project: project.title, proof: pkg.title,
                    files: current!.files.map((f) => f.original_filename ?? f.file?.original_filename ?? '').filter(Boolean), deployment: current!.deployment_ref }} checklist={internalChecklist} /></div>
              </details>
            )}
          </Card>

          {(pkg.status === 'approved' || finalFiles.length > 0) && (
            <Card id="final-files">
              <CardTitle>Final files</CardTitle>
              {finalFiles.length > 0 && <div className="mb-4"><FinalFilesList files={finalFiles} /></div>}
              {finalFiles.length > 0 && (
                <details className="mb-4 rounded-2xl border border-line bg-paper/50 p-4">
                  <summary className="cursor-pointer text-sm font-semibold">Add a final file to the client’s Brand Hub</summary>
                  <div className="mt-3"><PromoteFileForm path={`/admin/projects/${id}/proofs/${pkgId}`} profiles={brands ?? []}
                    files={finalFiles.filter((f) => f.file).map((f) => ({ id: f.file_id, name: f.file!.original_filename }))} /></div>
                </details>
              )}
              {pkg.status === 'approved' && <FinalFilesForm projectId={id} pkgId={pkgId} idempotencyKey={randomUUID()} unsent={unsent} maxMb={maxUploadMb()} />}
            </Card>
          )}

          <Card id="feedback">
            <CardTitle>Client feedback {feedback.some((f) => f.status === 'submitted') && <Badge tone="attention">{feedback.filter((f) => f.status === 'submitted').length} new</Badge>}</CardTitle>
            <FeedbackList feedback={feedback} versions={pkg.versions}
              controls={(f) => approvedVersions.has(f.artwork_version_id) ? null : <FeedbackStatusButtons projectId={id} pkgId={pkgId} feedbackId={f.id} status={f.status} />}
              itemControls={(i, f) => approvedVersions.has(f.artwork_version_id) ? null : <FeedbackStatusButtons projectId={id} pkgId={pkgId} itemId={i.id} status={i.status} small />} />
          </Card>

          <Card id="history">
            <CardTitle>Version history</CardTitle>
            <VersionHistory versions={pkg.versions} website={website} admin compareHref={`/admin/projects/${id}/proofs/${pkgId}/compare`} />
          </Card>
        </div>
        )}

        <div className="space-y-6">
          <BriefCard projectId={id} source={project.source as unknown as SourceRequest | null} board={project.board as unknown as Board | null} />
          {reminders && (
            <Card id="reminders" data-testid="proof-reminders">
              <CardTitle>Review reminders {reminders.paused && <Badge tone="muted">Paused</Badge>}{!reminders.orgEnabled && <Badge tone="muted">Off for this client</Badge>}</CardTitle>
              <p className="mb-3 text-sm text-ink-soft">
                {pkg.versions.find((v) => v.status === 'published')?.requested_review_date
                  ? <>Emails go {describeSteps(reminders.ownSteps ?? reminders.orgSteps)}, between 9am and 6pm NZ time, until the client approves, asks for changes or a new version is published.</>
                  : <>Set a review date on the version to schedule reminders. You can still send one by hand.</>}
              </p>
              <ProofRemindersForm projectId={id} pkgId={pkgId} paused={reminders.paused} ownSteps={reminders.ownSteps} orgSteps={reminders.orgSteps} />
              <div className="mt-4 border-t border-line pt-4"><SendReminderButton projectId={id} pkgId={pkgId} /></div>
              <h3 className="mb-2 mt-4 text-sm font-semibold">History</h3>
              {reminders.history.length === 0 ? <p className="text-sm text-ink-faint">No reminders yet.</p> : (
                <ul className="space-y-1 text-sm" data-testid="reminder-history">
                  {reminders.history.map((r) => (
                    <li key={r.id} className="flex flex-wrap justify-between gap-2">
                      <span>{r.kind === 'manual' ? 'Sent by Red Cherry' : r.step === 0 ? 'On the review date' : `${r.step} days late`}{r.version_number ? ` · v${r.version_number}` : ''}</span>
                      <span className="text-ink-soft">{OUTCOME_LABELS[r.outcome] ?? r.outcome}{r.recipients ? ` (${r.recipients})` : ''} · {formatDateTime(r.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <Card>
            <CardTitle>Reviewers</CardTitle>
            <ReviewersForm projectId={id} pkgId={pkgId} orgId={pkg.organisation_id} people={people} selected={(reviewers ?? []).map((r) => r.user_id)} />
          </Card>
          <Card>
            <CardTitle>{concept ? 'Designated approvers' : 'Who can approve'}</CardTitle>
            {concept && <p className="mb-2 text-xs text-ink-faint">They can make the final concept selection when it is restricted to approvers. This is not artwork approval.</p>}
            {approvers.length === 0 && <p className="text-sm text-ink-soft">No one at {project.organisation.name} {concept ? 'is a designated approver' : 'can approve this'} yet.</p>}
            <ul className="space-y-1 text-sm">
              {approvers.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2" data-testid="approver">
                  <span>{a.user?.full_name ?? a.user?.email} <span className="text-ink-faint">· {scope(a)}</span></span>
                  {a.proof_package_id && <form action={revokeApproverAction.bind(null, id, pkgId, a.id)}><button className={`${buttonStyles.ghost} px-2 py-1 text-xs`}>Remove</button></form>}
                </li>
              ))}
            </ul>
            <GrantApproverForm projectId={id} pkgId={pkgId} orgId={pkg.organisation_id} people={people.filter((p) => !approverIds.has(p.id))} />
            <p className="mt-3 text-xs text-ink-faint">Organisation-wide and project approvers are managed on the client&apos;s page.</p>
          </Card>
          {website && (
            <>
              <Card>
                <CardTitle>Staging login</CardTitle>
                <StagingCredentialsForm projectId={id} pkgId={pkgId} saved={Boolean(pkg.staging_credential_secret_id)} />
              </Card>
              <Card>
                <CardTitle>Pages to review</CardTitle>
                <ul className="mb-3 space-y-1 text-sm">
                  {(pages ?? []).length === 0 && <li className="text-ink-faint">No pages listed. Clients can still give general feedback.</li>}
                  {(pages ?? []).map((pg) => (
                    <li key={pg.id} className="flex items-center justify-between gap-2" data-testid="website-page">
                      <span>{pg.title} <span className="text-ink-faint">{pg.path}</span></span>
                      <form action={archiveWebsitePageAction.bind(null, id, pkgId, pg.id)}><button className={`${buttonStyles.ghost} px-2 py-1 text-xs`}>Remove</button></form>
                    </li>
                  ))}
                </ul>
                <WebsitePageForm projectId={id} pkgId={pkgId} orgId={pkg.organisation_id} />
              </Card>
              <Card>
                <CardTitle>Launch checklist <Badge tone="muted">Red Cherry only</Badge></CardTitle>
                <LaunchChecklist projectId={id} pkgId={pkgId} checks={checks ?? []} locked={launchStatus === 'launched'} />
              </Card>
              <Card id="launch">
                <CardTitle>Launch {launchStatus === 'ready_for_launch' && <Badge tone="progress">Ready for launch</Badge>}{launchStatus === 'launched' && <Badge tone="success">Launched</Badge>}</CardTitle>
                <LaunchStatusForm projectId={id} pkgId={pkgId} status={launchStatus} approved={pkg.status === 'approved'}
                  checklistDone={(checks ?? []).length > 0 && (checks ?? []).every((c) => c.is_done)} liveUrl={pkg.live_url ?? null} />
              </Card>
            </>
          )}
          {pkg.versions.some((v) => v.requested_review_date && v.status === 'published') && (
            <p className="text-xs text-ink-faint">Feedback requested by {formatDate(pkg.versions.find((v) => v.status === 'published')!.requested_review_date)}</p>
          )}
        </div>
      </div>
    </>
  );
}

type SourceRequest = { id: string; title: string; submitted_at: string | null; submitted_snapshot: { request?: Record<string, unknown>; category?: string | null; moodboard?: { items?: unknown[] } | null; brief?: { template_name: string; questions: BriefField[]; answers: Record<string, unknown> } | null } | null };
type Board = { id: string; status: string; last_revised_at: string | null; revisions: Array<{ id: string; summary: string | null; created_at: string }> } | Board[];

/** The client's original brief (as submitted) beside the feedback, plus any later mood-board changes. */
function BriefCard({ projectId, source, board: rawBoard }: { projectId: string; source: SourceRequest | null; board: Board | null }) {
  const board = Array.isArray(rawBoard) ? rawBoard[0] ?? null : rawBoard;
  const r = source?.submitted_snapshot?.request ?? {};
  const field = (k: string, label: string) => (typeof r[k] === 'string' && r[k] ? <div key={k}><dt className="text-xs text-ink-faint">{label}</dt><dd className="whitespace-pre-wrap">{String(r[k])}</dd></div> : null);
  const revisions = board && !Array.isArray(board) ? [...(board.revisions ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) : [];
  return (
    <Card id="brief">
      <CardTitle>Original brief</CardTitle>
      {!source ? <p className="text-sm text-ink-soft">This project was set up directly, without a job request.</p> : (
        <details open className="text-sm">
          <summary className="cursor-pointer font-medium">{source.title} <span className="font-normal text-ink-faint">· submitted {formatDate(source.submitted_at)}</span></summary>
          <dl className="mt-2 space-y-2">
            {field('description', 'Description')}
            {field('deliverables', 'Deliverables')}
            {field('intended_use', 'Intended use')}
            {field('preferred_colours', 'Preferred colours')}
            {field('avoid_colours', 'Colours to avoid')}
            {field('style_keywords', 'Style')}
            {field('desired_feeling', 'Desired feeling')}
            {field('dislikes', 'Dislikes')}
          </dl>
          {source.submitted_snapshot?.brief && (
            <div className="mt-3 border-t border-line pt-3">
              <BriefAnswersView templateName={source.submitted_snapshot.brief.template_name} fields={source.submitted_snapshot.brief.questions ?? []} answers={source.submitted_snapshot.brief.answers ?? {}} />
            </div>
          )}
          <p className="mt-2"><Link href={`/admin/requests/${source.id}`} className="text-cherry-700 hover:underline">Full request as submitted →</Link></p>
        </details>
      )}
      {board && !Array.isArray(board) && (
        <div className="mt-3 border-t border-line pt-3 text-sm">
          <p><Link href={`/admin/projects/${projectId}#moodboard`} className="text-cherry-700 hover:underline">Mood board →</Link></p>
          {revisions.length > 0 ? (
            <ul className="mt-1 space-y-1 text-xs text-ink-soft">
              {revisions.slice(0, 5).map((v) => <li key={v.id}>Changed by the client {formatDate(v.created_at)}{v.summary ? `: “${v.summary}”` : ''}</li>)}
            </ul>
          ) : <p className="mt-1 text-xs text-ink-faint">Unchanged since the request was submitted.</p>}
        </div>
      )}
    </Card>
  );
}
