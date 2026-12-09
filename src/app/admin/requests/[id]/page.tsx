import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { AttachmentList, BriefSummary, RequestStatusBadge, RequestThread } from '@/components/requests';
import { ButtonLink, Card, CardTitle, Notice, PageHeader, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { loadRequest } from '@/lib/requests';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { BrandReferences } from '@/components/brand-hub';
import { loadBrandReferences } from '@/lib/brand';
import { loadRequestBrief } from '@/lib/brief';
import { ReusedFiles } from '@/components/duplicate';
import { BriefAnswersView } from '@/components/brief-answers';
import { markUnderReviewAction } from '../actions';
import { AcceptForm, DeclineForm, InfoForm } from '../forms';

export const metadata: Metadata = { title: 'Job request' };

export default async function AdminRequestPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const supabase = await createClient();
  const r = await loadRequest(supabase, id);
  const brandRefs = r ? await loadBrandReferences(supabase, { jobRequestId: r.request.id }) : [];
  const brief = r ? await loadRequestBrief(supabase, r.request) : { templateName: null, fields: [], answers: {} };
  if (!r || r.request.status === 'draft') notFound();
  const q = r.request;
  const { data: categories } = await supabase.from('project_categories').select('id, name').eq('is_active', true).order('sort_order');
  const open = ['submitted', 'under_review', 'awaiting_information'].includes(q.status);
  const requester = q.requester as { full_name: string | null; email: string } | null;
  const revised = r.board?.last_revised_at;

  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/requests" className="text-ink-soft hover:text-cherry-800">← All requests</Link></p>
      <PageHeader eyebrow={`${q.organisation.name} · job request`} title={q.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><RequestStatusBadge status={q.status} />
          Submitted {formatDateTime(q.submitted_at)} by {requester?.full_name ?? requester?.email}</span>}
        actions={q.project_id && <ButtonLink href={`/admin/projects/${q.project_id}`}>Open project</ButtonLink>} />
      {r.copiedFrom && <p className="-mt-4 mb-6 text-sm text-ink-soft">Repeat of an earlier {r.copiedFrom.kind}: <a className="text-cherry-700 hover:underline" href={r.copiedFrom.kind === 'request' ? `/admin/requests/${r.copiedFrom.id}` : `/admin/projects/${r.copiedFrom.id}`}>{r.copiedFrom.title}</a></p>}

      {revised && <div className="mb-6"><Notice>The client updated their mood board on {formatDateTime(revised)}. Changes are highlighted below.</Notice></div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Creative Brief &amp; Inspiration</h2>
              <nav className="flex gap-1 text-sm" aria-label="Jump to">
                <a href="#brief" className={buttonStyles.ghost}>Brief</a>
                {r.board && <a href="#moodboard" className={buttonStyles.ghost}>Mood board</a>}
                <a href="#files" className={buttonStyles.ghost}>Files ({r.attachments.length})</a>
              </nav>
            </div>
            <div id="brief"><BriefSummary r={r} /></div>
            {brief.templateName && <div className="mt-6 border-t border-line pt-6"><BriefAnswersView templateName={brief.templateName} fields={brief.fields} answers={brief.answers} files={r.attachments} /></div>}
          </Card>
          {r.board && (
            <Card id="moodboard">
              <CardTitle>Mood board · {r.board.items.filter((i) => !i.removed_at).length} items</CardTitle>
              <MoodboardBuilder boardId={r.board.id} boardStatus={r.board.status} items={r.board.items} editable={false}
                submittedAt={r.board.submitted_at} lastRevisedAt={null} maxMb={maxUploadMb()} showRemoved />
              <p className="mt-3 text-xs text-ink-faint">Click an image to enlarge it. Links open the client&apos;s example in a new tab.</p>
            </Card>
          )}
          <Card id="files">
            <CardTitle>Supporting files</CardTitle>
            <AttachmentList files={r.attachments} empty={r.reusedFiles.length ? '' : 'The client did not attach any files.'} />
            <ReusedFiles requestId={id} files={r.reusedFiles} canRemove={false} />
            {brandRefs.length > 0 && <div className="mt-4 border-t border-line pt-4"><h3 className="mb-2 text-sm font-semibold">From the Brand Hub</h3><BrandReferences refs={brandRefs} /></div>}
          </Card>
          <Card>
            <CardTitle>Request history</CardTitle>
            {r.updates.length ? <RequestThread updates={r.updates} /> : <p className="text-sm text-ink-soft">No follow-ups yet.</p>}
          </Card>
        </div>

        <div className="space-y-6">
          {open ? (
            <>
              {q.status === 'submitted' && (
                <form action={markUnderReviewAction.bind(null, id)}><button className={`${buttonStyles.secondary} w-full`}>Mark as under review</button></form>
              )}
              <Card><CardTitle>Accept job</CardTitle><AcceptForm requestId={id} title={q.title} categoryId={q.category_id} categories={categories ?? []} /></Card>
              <Card><CardTitle>Request more information</CardTitle><InfoForm requestId={id} /></Card>
              <Card><CardTitle>Decline job</CardTitle><DeclineForm requestId={id} /></Card>
            </>
          ) : (
            <Card>
              <CardTitle>Decision</CardTitle>
              <p className="text-sm"><RequestStatusBadge status={q.status} /> {q.decided_at && <span className="text-ink-soft">on {formatDateTime(q.decided_at)}</span>}</p>
              {q.decision_note && <p className="mt-2 text-sm text-ink-soft">{q.decision_note}</p>}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
