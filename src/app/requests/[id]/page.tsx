import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { FileUploader } from '@/components/file-uploader';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { PortalFrame } from '@/components/portal-frame';
import { AttachmentList, BriefSummary, RequestStatusBadge, RequestThread } from '@/components/requests';
import { ButtonLink, Card, CardTitle, Notice, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { loadRequest } from '@/lib/requests';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { randomUUID } from 'node:crypto';
import { RequestSimilarWork, ReusedFiles } from '@/components/duplicate';
import { BrandReferences } from '@/components/brand-hub';
import { loadBrandReferences } from '@/lib/brand';
import { loadRequestBrief } from '@/lib/brief';
import { BriefAnswersView } from '@/components/brief-answers';
import { ReplyForm } from '../forms';

export const metadata: Metadata = { title: 'Job request' };

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ submitted?: string; replied?: string }> }) {
  const user = await requireUser();
  if (user.isAdmin) redirect(`/admin/requests/${(await params).id}`);
  const { id } = await params;
  const { submitted, replied } = await searchParams;
  const supabase = await createClient();
  const r = await loadRequest(supabase, id);
  const brandRefs = r ? await loadBrandReferences(supabase, { jobRequestId: r.request.id }) : [];
  const brief = r ? await loadRequestBrief(supabase, r.request) : { templateName: null, fields: [], answers: {} };
  if (!r) notFound();
  if (r.request.status === 'draft') redirect(`/requests/${id}/edit?step=review`);

  const q = r.request;
  const open = ['submitted', 'under_review', 'awaiting_information'].includes(q.status);
  const canAdd = open && (q.submitted_by === user.id || user.memberships.some((m) => m.organisation.id === q.organisation_id && m.role === 'client_manager'));
  const path = `/requests/${id}`;
  const isManager = user.memberships.some((m) => m.organisation.id === q.organisation_id && m.role === 'client_manager');
  const maxMb = maxUploadMb();

  return (
    <PortalFrame user={user}>
      {submitted && (
        <div className="mb-6">
          <Notice tone="success">
            <p className="font-medium">Thank you — your request has been sent to Red Cherry.</p>
            <p className="mt-1">We will review it and be in touch. Submitting a request does not confirm that the work is accepted, or any price or completion date.</p>
          </Notice>
        </div>
      )}
      {replied && <div className="mb-6"><Notice tone="success">Thanks — your reply has been sent to Red Cherry and added to the request history.</Notice></div>}
      <PageHeader eyebrow={`Job request · ${q.organisation.name}`} title={q.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><RequestStatusBadge status={q.status} /> Sent {formatDateTime(q.submitted_at)}</span>}
        actions={<div className="flex flex-wrap items-start gap-2">
          {q.project_id && <ButtonLink href={`/projects/${q.project_id}`}>Open the project</ButtonLink>}
          {isManager && <RequestSimilarWork source={{ requestId: id }} idempotencyKey={randomUUID()} hasMoodboard={!!r.board} hasFiles={r.attachments.length + r.reusedFiles.length > 0} />}
        </div>} />
      {r.copiedFrom && <p className="-mt-4 mb-6 text-sm text-ink-soft">Based on an earlier {r.copiedFrom.kind}: <a className="text-cherry-700 hover:underline" href={r.copiedFrom.kind === 'request' ? `/requests/${r.copiedFrom.id}` : `/projects/${r.copiedFrom.id}`}>{r.copiedFrom.title}</a></p>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {q.status === 'awaiting_information' && (
            <Card className="border-warn-700/30">
              <CardTitle>Red Cherry needs a little more information</CardTitle>
              <RequestThread updates={r.updates.filter((u) => u.kind === 'info_request').slice(-1)} />
              <div className="mt-4"><ReplyForm requestId={id} prompt="Your reply" /></div>
            </Card>
          )}
          <Card><BriefSummary r={r} />{brief.templateName && <div className="mt-6 border-t border-line pt-6"><BriefAnswersView templateName={brief.templateName} fields={brief.fields} answers={brief.answers} files={r.attachments} /></div>}</Card>
          {r.board && (
            <Card id="moodboard">
              <CardTitle>Mood board</CardTitle>
              <MoodboardBuilder boardId={r.board.id} boardStatus={r.board.status} items={r.board.items} editable={canAdd}
                requestId={id} projectId={r.board.project_id} submittedAt={r.board.submitted_at} lastRevisedAt={r.board.last_revised_at}
                maxMb={maxMb} revalidate={path} />
            </Card>
          )}
          <Card>
            <CardTitle>Supporting files</CardTitle>
            <AttachmentList files={r.attachments} empty={r.reusedFiles.length ? '' : 'No supporting files.'} />
            <ReusedFiles requestId={id} files={r.reusedFiles} canRemove={false} />
            {brandRefs.length > 0 && <div className="mt-4 border-t border-line pt-4"><h3 className="mb-2 text-sm font-semibold">From the Brand Hub</h3><BrandReferences refs={brandRefs} /></div>}
            {canAdd && <div className="mt-4"><FileUploader jobRequestId={id} category="request_attachment" maxMb={maxMb} label="Add more files" /></div>}
          </Card>
        </div>
        <div className="space-y-6">
          <Card>
            <CardTitle>Updates</CardTitle>
            {r.updates.length ? <RequestThread updates={r.updates} /> : <p className="text-sm text-ink-soft">No updates yet.</p>}
            {canAdd && q.status !== 'awaiting_information' && (
              <div className="mt-4 border-t border-line pt-4"><ReplyForm requestId={id} prompt="Add information to your request" /></div>
            )}
            <p className="mt-4 text-xs text-ink-faint">Your original request is kept exactly as submitted. Anything you add here is recorded with the date.</p>
          </Card>
          {q.status === 'declined' && q.decision_note && <Notice>Note from Red Cherry: {q.decision_note}</Notice>}
          <p className="text-sm"><Link className="text-cherry-700 hover:underline" href="/requests">← All requests</Link></p>
        </div>
      </div>
    </PortalFrame>
  );
}
