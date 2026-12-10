import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PortalFrame } from '@/components/portal-frame';
import { randomUUID } from 'node:crypto';
import { ApprovalRecords, FeedbackList, FinalFilesList, ProofStatusBadge, VersionDetails, VersionHistory } from '@/components/proofs';
import { Card, CardTitle, Notice, PageHeader, buttonStyles } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { loadChecklistVersion } from '@/lib/checklists';
import { currentOf, loadApprovals, loadDeclaration, loadFeedback, loadFinalFiles, loadPackage, loadPreviews } from '@/lib/proofs';
import { PreviewThumbnails } from '@/components/compare';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { ClientConceptView } from './concept-view';
import { CorrectDiagnostics } from '../diagnostics-fields';
import { parseUserAgent } from '@/lib/diagnostics';
import { headers } from 'next/headers';
import { AmendmentForm, ApprovePanel, FeedbackForm, StagingLogin } from '../forms';

export const metadata: Metadata = { title: 'Review' };

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ id: string; pkg: string }>; searchParams: Promise<{ approved?: string; sent?: string }> }) {
  const user = await requireUser();
  const { id, pkg: pkgId } = await params;
  if (user.isAdmin) redirect(`/admin/projects/${id}/proofs/${pkgId}`);
  const sp = await searchParams;
  const justApproved = sp.approved === '1';
  const supabase = await createClient();
  const pkg = await loadPackage(supabase, pkgId); // RLS: drafts and other organisations' proofs are invisible
  if (!pkg || pkg.project_id !== id) notFound();
  if (pkg.proof_type === 'concept_selection') return <ClientConceptView supabase={supabase} user={user} pkg={pkg} sent={sp.sent} />;
  const website = pkg.proof_type === 'website_preview';

  const [{ data: project }, feedback, { data: pages }, approvals, declaration, { data: perms }, finalFiles] = await Promise.all([
    supabase.from('projects').select('id, title, reference, status, organisation:organisations!inner(id, name)').eq('id', id).single(),
    loadFeedback(supabase, pkgId),
    website ? supabase.from('website_pages').select('id, title, path').eq('proof_package_id', pkgId).is('archived_at', null).order('sort_order')
      : Promise.resolve({ data: [] as { id: string; title: string; path: string }[] }),
    loadApprovals(supabase, pkgId),
    loadDeclaration(supabase, website ? 'website_client' : 'client'),
    supabase.from('artwork_approval_permissions').select('project_id, proof_package_id').eq('user_id', user.id).is('revoked_at', null),
    loadFinalFiles(supabase, pkgId),
  ]);
  if (!project) notFound();
  const current = currentOf(pkg);
  const [clientChecklist, previews] = await Promise.all([
    loadChecklistVersion(supabase, current?.client_checklist_version_id),
    current && !website ? loadPreviews(supabase, current.files.map((f) => f.file_id)) : Promise.resolve(null), // RLS: only files this client can see
  ]);
  const closedProject = ['archived', 'declined'].includes(project.status);
  const open = current && current.review_status !== 'approved' && !['approved', 'archived'].includes(pkg.status) && !closedProject;
  const canApprove = (perms ?? []).some((p) => (p.project_id === null || p.project_id === id) && (p.proof_package_id === null || p.proof_package_id === pkgId));
  const signedOff = current ? approvals.some((a) => a.artwork_version_id === current.id && a.approval_type !== 'internal') : false;
  const blocked = current ? feedback.some((f) => f.artwork_version_id === current.id && f.kind === 'change_request' && ['submitted', 'acknowledged', 'in_progress'].includes(f.status)) : false;
  const isManager = user.memberships.some((m) => m.role === 'client_manager' && m.organisation.id === project.organisation.id);
  const captured = website ? parseUserAgent((await headers()).get('user-agent')) : undefined;
  const myOpen = (f: { status: string }) => !['resolved', 'superseded'].includes(f.status);

  return (
    <PortalFrame user={user}>
      <p className="mb-4 text-sm"><Link href={`/projects/${id}#proofs`} className="text-ink-soft hover:text-cherry-800">← {project.title}</Link></p>
      <PageHeader eyebrow={`${project.organisation.name} · ${project.reference} · ${website ? 'Website preview' : 'Artwork proof'}`} title={pkg.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><ProofStatusBadge status={pkg.status} />
          {current && <span className="text-sm text-ink-soft">Version {current.version_number} · published {formatDateTime(current.published_at)}</span>}</span>} />
      {pkg.developed_from && <p className="-mt-4 mb-4 text-sm text-ink-soft">Developed from <Link href={`/projects/${id}/proofs/${pkg.developed_from.proof_package_id}`} className="text-cherry-700 hover:underline">your selected direction: Concept {pkg.developed_from.label} — {pkg.developed_from.title}</Link></p>}
      {pkg.description && <p className="-mt-4 mb-6 max-w-3xl whitespace-pre-wrap text-sm text-ink-soft">{pkg.description}</p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {current && (
            <Card id="current">
              <CardTitle>Version {current.version_number}</CardTitle>
              {website && current.preview_url && (
                <div className="mb-4 space-y-3">
                  <a href={current.preview_url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className={buttonStyles.primary}>Open the website preview ↗</a>
                  <p className="text-xs text-ink-faint">Opens in a new tab. This is a private preview of version {current.version_number}; it is not live.</p>
                  {pkg.staging_credential_secret_id && <StagingLogin pkgId={pkg.id} />}
                </div>
              )}
              <VersionDetails v={{ ...current, preview_url: null }} website={website} />
              {previews && current.files.length > 0 && (
                <div className="mt-4 border-t border-line pt-4" data-testid="client-current-preview">
                  <h3 className="mb-2 text-sm font-semibold">Pages</h3>
                  <PreviewThumbnails files={current.files} previews={previews} downloads={false} />
                  <p className="mt-2 text-xs text-ink-faint">Select a page to see it full size. Previews are for checking only; download the file for print-accurate colour.</p>
                </div>
              )}
            </Card>
          )}

          {finalFiles.length > 0 && (
            <Card id="final-files">
              <CardTitle>Your final files</CardTitle>
              <FinalFilesList files={finalFiles} />
            </Card>
          )}

          {current && (
            <Card id="approval">
              <CardTitle>Approval</CardTitle>
              {justApproved && signedOff && <div className="mb-4"><Notice tone="success">Approved. Thank you — Red Cherry has been told.</Notice></div>}
              {signedOff || approvals.length > 0 ? <div className="mb-4"><ApprovalRecords approvals={approvals} website={website} /></div> : null}
              {!signedOff && open && (
                !canApprove ? <p className="text-sm text-ink-soft">Only your organisation&apos;s designated approver can approve this {website ? 'website' : 'artwork'}.</p>
                : blocked ? <Notice>There is an open change request on version {current.version_number}. Red Cherry will resolve it or send a new version before it can be approved.</Notice>
                : declaration ? <ApprovePanel projectId={id} pkgId={pkgId} versionId={current.id} versionNumber={current.version_number ?? 1} declaration={declaration} idempotencyKey={randomUUID()} website={website}
                  summary={{ organisation: project.organisation.name, project: project.title, proof: pkg.title,
                    files: current.files.map((f) => f.original_filename ?? '').filter(Boolean), deployment: current.deployment_ref }} checklist={clientChecklist} />
                : null
              )}
            </Card>
          )}

          <Card id="feedback">
            <CardTitle>{open ? 'Your feedback' : 'Feedback'}</CardTitle>
            {current && open ? (
              <FeedbackForm projectId={id} pkgId={pkgId} versionId={current.id} versionNumber={current.version_number ?? 1} website={website}
                pages={pages ?? []} stagingOrigin={pkg.staging_origin} maxMb={maxUploadMb()} captured={captured} />
            ) : (
              <Notice>{pkg.status === 'approved' ? 'This has been approved. Thank you!' : closedProject ? 'This project is closed.' : 'Feedback is not open for this proof.'}</Notice>
            )}
          </Card>

          <Card id="history-feedback">
            <CardTitle>Feedback so far</CardTitle>
            <FeedbackList feedback={feedback} versions={pkg.versions}
              amend={(f) => (f.author_id === user.id && myOpen(f)
                ? <AmendmentForm projectId={id} pkgId={pkgId} feedbackId={f.id} /> : null)}
              itemExtra={website && !closedProject ? (i, f) => ((f.author_id === user.id || isManager) && !i.is_general
                ? <CorrectDiagnostics projectId={id} pkgId={pkgId} itemId={i.id} current={i.diagnostics?.[0] ?? null} /> : null) : undefined} />
          </Card>
        </div>

        <div className="space-y-6">
          {website && (pages ?? []).length > 0 && (
            <Card>
              <CardTitle>Pages to review</CardTitle>
              <ul className="space-y-1 text-sm">{(pages ?? []).map((p) => <li key={p.id}>{p.title} <span className="text-ink-faint">{p.path}</span></li>)}</ul>
            </Card>
          )}
          <Card id="versions">
            <CardTitle>All versions</CardTitle>
            <VersionHistory versions={pkg.versions} website={website} admin={false} compareHref={`/projects/${id}/proofs/${pkgId}/compare`} />
          </Card>
        </div>
      </div>
    </PortalFrame>
  );
}
