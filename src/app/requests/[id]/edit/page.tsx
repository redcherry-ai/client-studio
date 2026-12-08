import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { MoodboardBuilder } from '@/components/moodboard-builder';
import { PortalFrame } from '@/components/portal-frame';
import { AttachmentList, BriefSummary, REQUEST_STEPS, Stepper, type RequestStep } from '@/components/requests';
import { FileUploader } from '@/components/file-uploader';
import { Card, PageHeader } from '@/components/ui';
import { BrandAssetPicker } from '@/components/brand-hub-client';
import { BrandReferences } from '@/components/brand-hub';
import { loadBrandPickerOptions, loadBrandReferences } from '@/lib/brand';
import { requireUser } from '@/lib/auth/dal';
import { loadRequest, missingForSubmit } from '@/lib/requests';
import { loadRequestBrief } from '@/lib/brief';
import { BriefQuestions, TemplateChooser } from '@/components/brief-questions';
import { BriefAnswersView } from '@/components/brief-answers';
import { ReusedFiles } from '@/components/duplicate';
import { Notice } from '@/components/ui';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { BriefForm, DetailsForm, SubmitPanel } from '../../forms';

export const metadata: Metadata = { title: 'Edit job request' };

export default async function EditRequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ step?: string; copied?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { step: rawStep, copied } = await searchParams;
  const step = (REQUEST_STEPS.some((s) => s.key === rawStep) ? rawStep : 'details') as RequestStep;
  const supabase = await createClient();
  const r = await loadRequest(supabase, id);
  if (!r) notFound();
  if (r.request.status !== 'draft') redirect(`/requests/${id}`);

  const [{ data: categories }, brandOptions, brandRefs] = await Promise.all([
    supabase.from('project_categories').select('id, name').eq('is_active', true).order('sort_order'),
    loadBrandPickerOptions(supabase, r.request.organisation.id),
    loadBrandReferences(supabase, { jobRequestId: id }),
  ]);
  const [brief, { data: briefMissing }] = await Promise.all([
    loadRequestBrief(supabase, r.request),
    supabase.rpc('get_brief_missing', { p_job_request_id: id }),
  ]);
  const missing = missingForSubmit(r, (briefMissing as string[] | null) ?? []);
  const path = `/requests/${id}/edit`;
  const maxMb = maxUploadMb();
  const board = (
    <MoodboardBuilder boardId={r.board?.id ?? null} boardStatus={r.board?.status ?? null} items={r.board?.items ?? []} editable
      requestId={id} submittedAt={null} lastRevisedAt={null} maxMb={maxMb} revalidate={path} />
  );

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow={`Draft · ${r.request.organisation.name}`} title={r.request.title} />
      {(r.request.duplicated_from_request_id || r.request.duplicated_from_project_id) && (
        <div className="mb-6" data-testid="copied-notice"><Notice tone={copied ? 'success' : 'info'}>
          <p className="font-medium">{copied ? 'Your new draft is ready.' : 'This draft is a copy.'} {r.copiedFrom && <>It is based on “{r.copiedFrom.title}”.</>}</p>
          <p className="mt-1">Please check dates, quantities and anything else that has changed — items to check are marked “Please check”. Nothing is sent to Red Cherry until you submit.</p>
        </Notice></div>
      )}
      <Stepper requestId={id} current={step} missing={new Set(missing.map((m) => m.step))} />
      <Card className="max-w-5xl">
        {step === 'details' && <DetailsForm requestId={id} initial={r.request} categories={categories ?? []} checkDeliverables={(r.request.review_keys ?? []).includes('deliverables')} />}
        {step === 'questions' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold">About this job</h2>
              <p className="mt-1 text-sm text-ink-soft">A few questions for this type of work. Questions marked * are needed before you submit.</p>
            </div>
            {(brief.options?.length ?? 0) > 1 && (
              <TemplateChooser requestId={id} current={brief.templateId} options={(brief.options ?? []).map((o) => ({ id: o.id, name: o.name, description: o.description }))} />
            )}
            {brief.fields.length > 0 ? (
              <BriefQuestions key={brief.versionId ?? 'none'} fields={brief.fields} initial={brief.answers} method={r.request.briefing_method}
                requestId={id} attachments={[...r.attachments, ...r.reusedFiles]} maxMb={maxMb} reviewKeys={r.request.review_keys ?? []} />
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-ink-soft">{(brief.options?.length ?? 0) > 1 ? 'Choose the kind of job above to see its questions.' : 'There are no extra questions for this type of work.'}</p>
                <a href={`/requests/${id}/edit?step=brief`} className="inline-block rounded-full bg-cherry-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-cherry-800">Continue</a>
              </div>
            )}
          </div>
        )}
        {step === 'brief' && <BriefForm requestId={id} initial={r.request} moodboard={board} />}
        {step === 'files' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-base font-semibold">Supporting files</h2>
              <p className="mt-1 text-sm text-ink-soft">Existing logos, brand guidelines, photos, previous artwork, PDFs or anything else that helps. Optional.</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper/50 p-4">
              <h3 className="mb-1 text-sm font-semibold">From your Brand Hub</h3>
              <p className="mb-3 text-xs text-ink-soft">Reuse your logos, guidelines and images without uploading them again. The exact version you choose is kept with this request.</p>
              <BrandAssetPicker target={{ jobRequestId: id }} path={path}
                options={brandOptions.filter((o) => !brandRefs.some((b) => b.version?.asset?.id === o.id))}
                selected={brandRefs.map((b) => ({ referenceId: b.id, label: `${b.version?.asset?.title ?? 'Asset'} (v${b.version?.version_number})`, removable: true }))} />
            </div>
            {r.reusedFiles.length > 0 && <div><h3 className="mb-2 text-sm font-semibold">Reused from the earlier request</h3><ReusedFiles requestId={id} files={r.reusedFiles} canRemove /></div>}
            <FileUploader jobRequestId={id} category="request_attachment" maxMb={maxMb} label="Choose new files" />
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
            <BriefAnswersView templateName={brief.templateName} fields={brief.fields} answers={brief.answers} files={r.attachments} editHref={`/requests/${id}/edit?step=questions`} />
            {brandRefs.length > 0 && <section><h3 className="mb-2 text-sm font-semibold">From your Brand Hub</h3><BrandReferences refs={brandRefs} /></section>}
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
