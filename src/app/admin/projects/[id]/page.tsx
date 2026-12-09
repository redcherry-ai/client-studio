import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActivityList } from '@/components/activity-list';
import { Discussion } from '@/components/discussion';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { ProjectFiles } from '@/components/project-files';
import { ProofPackageList } from '@/components/proofs';
import { Badge, ButtonLink, Card, CardTitle, Notice, PageHeader, StatusBadge, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { PRIORITY_LABELS, ROLE_LABELS, formatDate, formatDateTime } from '@/lib/labels';
import { loadProject } from '@/lib/projects';
import { loadPackages } from '@/lib/proofs';
import type { BoardItem } from '@/lib/requests';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { BrandReferences } from '@/components/brand-hub';
import { RepeatProjectForm } from '@/components/duplicate';
import { BrandAssetPicker } from '@/components/brand-hub-client';
import { loadBrandPickerOptions, loadBrandReferences } from '@/lib/brand';
import { addProjectMemberAction, removeProjectMemberAction, setProjectStatusAction } from '@/app/projects/actions';
import { InternalNoteForm, ProjectForm } from '../forms';
import { NewPackageForm } from './proofs/forms';

export const metadata: Metadata = { title: 'Project' };

export default async function AdminProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ accepted?: string; created?: string }> }) {
  const me = await requireAdmin();
  const { id } = await params;
  const { accepted, created } = await searchParams;
  const supabase = await createClient();
  const p = await loadProject(supabase, id, { admin: true });
  if (!p) notFound();
  const [brandRefs, brandOptions] = await Promise.all([
    loadBrandReferences(supabase, { projectId: id, jobRequestId: (p.project.source as { id: string } | null)?.id ?? null }),
    loadBrandPickerOptions(supabase, p.project.organisation.id),
  ]);
  const pr = p.project;
  const [{ data: categories }, { data: admins }, { data: orgMembers }, packages] = await Promise.all([
    supabase.from('project_categories').select('id, name').order('sort_order'),
    supabase.from('profiles').select('id, full_name, email').eq('is_admin', true).eq('status', 'active'),
    supabase.from('organisation_memberships').select('user_id, role, user:profiles!organisation_memberships_user_id_fkey!inner(full_name, email, status)')
      .eq('organisation_id', pr.organisation.id).eq('status', 'active'),
    loadPackages(supabase, id),
  ]);
  const memberIds = new Set(p.members.map((m) => m.user_id));
  const contributors = (orgMembers ?? []).filter((m) => m.role === 'client_contributor' && m.user.status === 'active');
  const managers = (orgMembers ?? []).filter((m) => m.role === 'client_manager');
  const maxMb = maxUploadMb();
  const items = ((p.board?.items ?? []) as unknown as BoardItem[]).sort((a, b) => a.sort_order - b.sort_order);

  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/projects" className="text-ink-soft hover:text-cherry-800">← All projects</Link></p>
      {(accepted || created) && <div className="mb-6"><Notice tone="success">{accepted ? 'Job accepted. The project has been created and the client has been emailed.' : 'Project created. The client’s managers have been emailed.'}</Notice></div>}
      {(pr as { repeat_of_project_id?: string | null }).repeat_of_project_id && <p className="mb-2 text-sm text-ink-soft">Repeat of <a className="text-cherry-700 hover:underline" href={`/admin/projects/${(pr as { repeat_of_project_id: string }).repeat_of_project_id}`}>an earlier project</a></p>}
      <PageHeader eyebrow={`${pr.organisation.name} · ${pr.reference}`} title={pr.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={pr.status} />
          <Badge>{PRIORITY_LABELS[pr.priority as keyof typeof PRIORITY_LABELS]} priority</Badge>
          {pr.category && <Badge>{pr.category.name}</Badge>}
          {pr.agreed_completion_date && <span className="text-sm text-ink-soft">Due {formatDate(pr.agreed_completion_date)}</span>}</span>}
        actions={<div className="flex flex-wrap gap-2">
          {pr.source && <ButtonLink variant="secondary" href={`/admin/requests/${pr.source.id}`}>Original request</ButtonLink>}
          <RepeatProjectForm projectId={id} title={pr.title} />
          <form action={setProjectStatusAction.bind(null, id, pr.status === 'archived' ? 'in_progress' : 'archived')}>
            <button className={buttonStyles.secondary}>{pr.status === 'archived' ? 'Reopen project' : 'Archive project'}</button>
          </form>
        </div>} />

      <nav className="mb-6 flex flex-wrap gap-1 text-sm" aria-label="Sections">
        {[['#overview', 'Overview'], ['#proofs', 'Proofs'], ['#brand', 'Brand assets'], ['#files', 'Files'], ...(p.board ? [['#moodboard', 'Mood board']] : []), ['#discussion', 'Discussion'], ['#notes', 'Internal notes'], ['#activity', 'Activity']].map(([h, l]) => (
          <a key={h} href={h} className={buttonStyles.ghost}>{l}</a>))}
      </nav>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card id="overview">
            <CardTitle>Project details</CardTitle>
            <ProjectForm projectId={id} categories={categories ?? []}
              admins={(admins ?? []).map((a) => ({ id: a.id, name: a.full_name ?? a.email }))}
              initial={{ ...pr, priority: pr.priority, status: pr.status }} />
          </Card>
          <Card id="proofs">
            <CardTitle>Proofs &amp; previews</CardTitle>
            <ProofPackageList packages={packages} projectId={id} admin />
            <details className="mt-4 rounded-2xl border border-line bg-paper/50 p-4" open={packages.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold">New artwork proof or website preview</summary>
              <div className="mt-3"><NewPackageForm projectId={id} /></div>
            </details>
          </Card>
          <Card id="brand">
            <CardTitle>Brand assets</CardTitle>
            <BrandReferences refs={brandRefs} empty="No Brand Hub assets attached yet." />
            <div className="mt-4 border-t border-line pt-4"><BrandAssetPicker target={{ projectId: id }} path={`/admin/projects/${id}`}
              options={brandOptions.filter((o) => !brandRefs.some((b) => b.version?.asset?.id === o.id))}
              selected={brandRefs.filter((b) => b.project_id).map((b) => ({ referenceId: b.id, label: `${b.version?.asset?.title ?? 'Asset'} (v${b.version?.version_number})`, removable: true }))} /></div>
          </Card>
          <Card id="files">
            <CardTitle>Files</CardTitle>
            <ProjectFiles projectId={id} files={p.files} admin currentUserId={me.id} maxMb={maxMb} canUpload />
          </Card>
          {p.board && (
            <Card id="moodboard">
              <CardTitle>Mood board · {items.filter((i) => !i.removed_at).length} items</CardTitle>
              <MoodboardBuilder boardId={p.board.id} boardStatus={p.board.status as 'submitted'} items={items} editable={false}
                submittedAt={p.board.submitted_at} lastRevisedAt={null} maxMb={maxMb} showRemoved />
            </Card>
          )}
          <Card id="discussion">
            <CardTitle>Project discussion</CardTitle>
            <Discussion projectId={id} messages={p.messages} files={p.files} currentUserId={me.id} maxMb={maxMb} canPost />
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardTitle>Who can see this project</CardTitle>
            <p className="text-sm text-ink-soft">All Client Managers of {pr.organisation.name}:</p>
            <ul className="mb-3 mt-1 text-sm">{managers.map((m) => <li key={m.user_id}>{m.user.full_name ?? m.user.email} <span className="text-ink-faint">· {ROLE_LABELS.client_manager}</span></li>)}</ul>
            <p className="text-sm text-ink-soft">Assigned contributors:</p>
            <ul className="mt-1 space-y-1 text-sm">
              {p.members.length === 0 && <li className="text-ink-faint">None</li>}
              {p.members.map((m) => {
                const u = m.user as { full_name: string | null; email: string } | null;
                return (
                  <li key={m.user_id} className="flex items-center justify-between gap-2">{u?.full_name ?? u?.email}
                    <form action={removeProjectMemberAction.bind(null, id)}><input type="hidden" name="userId" value={m.user_id} /><button className={`${buttonStyles.ghost} px-2 py-1 text-xs`}>Remove</button></form>
                  </li>
                );
              })}
            </ul>
            {contributors.some((c) => !memberIds.has(c.user_id)) && (
              <form action={addProjectMemberAction.bind(null, id)} className="mt-3 flex gap-2">
                <label htmlFor="add-member" className="sr-only">Add contributor</label>
                <select id="add-member" name="userId" className="min-w-0 flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-sm">
                  {contributors.filter((c) => !memberIds.has(c.user_id)).map((c) => <option key={c.user_id} value={c.user_id}>{c.user.full_name ?? c.user.email}</option>)}
                </select>
                <button className={buttonStyles.secondary}>Add</button>
              </form>
            )}
          </Card>
          <Card id="notes" className="border-warn-700/20 bg-warn-50/40">
            <CardTitle>Internal notes <Badge tone="muted">Red Cherry only</Badge></CardTitle>
            <InternalNoteForm projectId={id} />
            <ul className="mt-4 space-y-3 text-sm">
              {p.notes.map((n) => {
                const a = n.author as { full_name: string | null; email: string } | null;
                return <li key={n.id} className="rounded-xl border border-line bg-surface p-3"><p className="text-xs text-ink-faint">{a?.full_name ?? a?.email} · {formatDateTime(n.created_at)}</p><p className="mt-1 whitespace-pre-wrap">{n.body}</p></li>;
              })}
            </ul>
          </Card>
          <Card id="activity">
            <CardTitle>Activity</CardTitle>
            <ActivityList events={p.activity} admin limit={40} />
          </Card>
        </div>
      </div>
    </>
  );
}
