import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ActivityList } from '@/components/activity-list';
import { Discussion } from '@/components/discussion';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { PortalFrame } from '@/components/portal-frame';
import { ProjectFiles } from '@/components/project-files';
import { ProofPackageList } from '@/components/proofs';
import { Badge, Card, CardTitle, Notice, PageHeader, StatusBadge } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { CLIENT_ACTION_TEXT, CLOSED_STATUSES, formatDate, type ProjectStatus } from '@/lib/labels';
import { loadProject } from '@/lib/projects';
import { loadPackages } from '@/lib/proofs';
import type { BoardItem } from '@/lib/requests';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { BrandReferences } from '@/components/brand-hub';
import { RequestSimilarWork } from '@/components/duplicate';
import { randomUUID } from 'node:crypto';
import { BrandAssetPicker } from '@/components/brand-hub-client';
import { loadBrandPickerOptions, loadBrandReferences } from '@/lib/brand';

export const metadata: Metadata = { title: 'Project' };

export default async function ClientProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (user.isAdmin) redirect(`/admin/projects/${id}`);
  const supabase = await createClient();
  const p = await loadProject(supabase, id, { admin: false });
  if (!p) notFound();
  const [brandRefs, brandOptions] = await Promise.all([
    loadBrandReferences(supabase, { projectId: id, jobRequestId: (p.project.source as { id: string } | null)?.id ?? null }),
    loadBrandPickerOptions(supabase, p.project.organisation.id),
  ]);
  const packages = await loadPackages(supabase, id);
  const pr = p.project;
  const closed = CLOSED_STATUSES.includes(pr.status as ProjectStatus);
  const action = CLIENT_ACTION_TEXT[pr.status as ProjectStatus];
  const contact = pr.assignee as { full_name: string | null; email: string } | null;
  const maxMb = maxUploadMb();
  const items = ((p.board?.items ?? []) as unknown as BoardItem[]).sort((a, b) => a.sort_order - b.sort_order);
  const path = `/projects/${id}`;

  return (
    <PortalFrame user={user}>
      <p className="mb-4 text-sm"><Link href="/projects" className="text-ink-soft hover:text-cherry-800">← All projects</Link></p>
      {action && <div className="mb-6"><Notice>{action}.</Notice></div>}
      <PageHeader eyebrow={`${pr.organisation.name} · ${pr.reference}`} title={pr.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={pr.status} />{pr.category && <Badge>{pr.category.name}</Badge>}</span>}
        actions={user.memberships.some((m) => m.organisation.id === pr.organisation.id && m.role === 'client_manager') &&
          <RequestSimilarWork source={{ projectId: id }} idempotencyKey={randomUUID()} hasMoodboard={!!p.board} hasFiles={false} />} />

      <nav className="mb-6 flex flex-wrap gap-1 text-sm" aria-label="Sections">
        {[['#overview', 'Overview'], ['#proofs', 'Proofs'], ['#brand', 'Brand assets'], ['#files', 'Files'], ...(p.board ? [['#moodboard', 'Mood board']] : []), ['#discussion', 'Discussion'], ['#activity', 'Activity']].map(([h, l]) => (
          <a key={h} href={h} className="rounded-full px-3 py-1.5 text-ink-soft hover:bg-cherry-50 hover:text-cherry-800">{l}</a>))}
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card id="overview">
            <CardTitle>Overview</CardTitle>
            {pr.description ? <p className="whitespace-pre-wrap text-sm">{pr.description}</p> : <p className="text-sm text-ink-soft">No description yet.</p>}
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-ink-faint">Requested completion</dt><dd>{formatDate(pr.requested_completion_date)}</dd></div>
              <div><dt className="text-ink-faint">Agreed completion</dt><dd>{pr.agreed_completion_date ? formatDate(pr.agreed_completion_date) : 'To be confirmed'}</dd></div>
              <div><dt className="text-ink-faint">Your Red Cherry contact</dt><dd>{contact?.full_name ?? contact?.email ?? 'Red Cherry team'}</dd></div>
            </dl>
          </Card>
          <Card id="proofs">
            <CardTitle>Proofs for review</CardTitle>
            <ProofPackageList packages={packages} projectId={id} admin={false} />
          </Card>
          <Card id="brand">
            <CardTitle>Brand assets</CardTitle>
            <BrandReferences refs={brandRefs} empty="No Brand Hub assets attached yet." />
            {!closed && <div className="mt-4 border-t border-line pt-4"><BrandAssetPicker target={{ projectId: id }} path={`/projects/${id}`}
              options={brandOptions.filter((o) => !brandRefs.some((b) => b.version?.asset?.id === o.id))}
              selected={brandRefs.filter((b) => b.project_id).map((b) => ({ referenceId: b.id, label: `${b.version?.asset?.title ?? 'Asset'} (v${b.version?.version_number})`, removable: false }))} /></div>}
          </Card>
          <Card id="files">
            <CardTitle>Files</CardTitle>
            <ProjectFiles projectId={id} files={p.files} admin={false} currentUserId={user.id} maxMb={maxMb} canUpload={!closed} />
          </Card>
          {p.board && (
            <Card id="moodboard">
              <CardTitle>Mood board</CardTitle>
              <MoodboardBuilder boardId={p.board.id} boardStatus={p.board.status as 'submitted'} items={items} editable={!closed}
                projectId={id} submittedAt={p.board.submitted_at} lastRevisedAt={p.board.last_revised_at} maxMb={maxMb} revalidate={path} />
            </Card>
          )}
          <Card id="discussion">
            <CardTitle>Project discussion</CardTitle>
            <Discussion projectId={id} messages={p.messages} files={p.files} currentUserId={user.id} maxMb={maxMb} canPost={!closed} />
          </Card>
        </div>
        <div className="space-y-6">
          <Card id="activity">
            <CardTitle>Recent activity</CardTitle>
            <ActivityList events={p.activity} admin={false} />
          </Card>
          {pr.source && <p className="text-sm"><Link className="text-cherry-700 hover:underline" href={`/requests/${pr.source.id}`}>View the original request</Link></p>}
        </div>
      </div>
    </PortalFrame>
  );
}
