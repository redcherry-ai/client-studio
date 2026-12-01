import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { PortalFrame } from '@/components/portal-frame';
import { AttachmentList, BriefSummary, REQUEST_STEPS, Stepper, type RequestStep } from '@/components/requests';
import { FileUploader } from '@/components/file-uploader';
import { Card, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { loadRequest, missingForSubmit } from '@/lib/requests';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { BriefForm, DetailsForm, SubmitPanel } from '../../forms';

export const metadata: Metadata = { title: 'Edit job request' };

export default async function EditRequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { step: rawStep } = await searchParams;
  const step = (REQUEST_STEPS.some((s) => s.key === rawStep) ? rawStep : 'details') as RequestStep;
  const supabase = await createClient();
  const r = await loadRequest(supabase, id);
  if (!r) notFound();
  if (r.request.status !== 'draft') redirect(`/requests/${id}`);

  const { data: categories } = await supabase.from('project_categories').select('id, name').eq('is_active', true).order('sort_order');
  const missing = missingForSubmit(r);
  const path = `/requests/${id}/edit`;
  const maxMb = maxUploadMb();
  const board = (
    <MoodboardBuilder boardId={r.board?.id ?? null} boardStatus={r.board?.status ?? null} items={r.board?.items ?? []} editable
      requestId={id} submittedAt={null} lastRevisedAt={null} maxMb={maxMb} revalidate={path} />
  );

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow={`Draft · ${r.request.organisation.name}`} title={r.request.title} />
      <Stepper requestId={id} current={step} missing={new Set(missing.map((m) => m.step))} />
      <Card className="max-w-5xl">
        {step === 'details' && <DetailsForm requestId={id} initial={r.request} categories={categories ?? []} />}
        {step === 'brief' && <BriefForm requestId={id} initial={r.request} moodboard={board} />}
        {step === 'files' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold">Supporting files</h2>
              <p className="mt-1 text-sm text-ink-soft">Existing logos, brand guidelines, photos, previous artwork, PDFs or anything else that helps. Optional.</p>
            </div>
            <FileUploader jobRequestId={id} category="request_attachment" maxMb={maxMb} label="Choose files" />
            <AttachmentList files={r.attachments} canRemove currentUserId={user.id} empty="No files added yet." />
            <div className="flex flex-wrap gap-3 border-t border-line pt-6">
              <a href={`/requests/${id}/edit?step=review`} className="rounded-full bg-cherry-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-cherry-800">Continue to review</a>
              <a href={`/requests/${id}/edit?step=brief`} className="rounded-full px-3 py-2.5 text-sm text-ink-soft hover:bg-cherry-50">← Back</a>
            </div>
          </div>
        )}
        {step === 'review' && (
          <div className="space-y-8">
            <BriefSummary r={r} editLinks />
            {r.request.briefing_method !== 'written' && (
              <section>
                <h3 className="mb-3 font-semibold">Mood board</h3>
                <MoodboardBuilder boardId={r.board?.id ?? null} boardStatus={r.board?.status ?? null} items={r.board?.items ?? []} editable={false}
                  submittedAt={null} lastRevisedAt={null} maxMb={maxMb} />
              </section>
            )}
            <section>
              <h3 className="mb-2 font-semibold">Supporting files</h3>
              <AttachmentList files={r.attachments} empty="No supporting files." />
            </section>
            <div className="border-t border-line pt-6"><SubmitPanel requestId={id} missing={missing} /></div>
          </div>
        )}
      </Card>
    </PortalFrame>
  );
}
