import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { ConceptGallery, ConceptHistory, chosenOf } from '@/components/concepts';
import { Badge, Card, CardTitle, Notice } from '@/components/ui';
import { CONCEPT_NOTICE, loadConceptReview } from '@/lib/concepts';
import type { createClient } from '@/lib/supabase/server';
import { maxUploadMb } from '@/lib/uploads';
import { AddConceptForm, ConceptEditor, ConceptSettingsForm, DevelopConceptButton, PublishConceptsForm } from '../concept-forms';

/** Red Cherry's view of a design concept selection review: build, publish, read responses, develop the chosen concept. */
export async function AdminConceptMain({ supabase, projectId, pkgId }: { supabase: Awaited<ReturnType<typeof createClient>>; projectId: string; pkgId: string }) {
  const review = await loadConceptReview(supabase, pkgId);
  const s = review.settings!;
  const published = Boolean(s.concept_published_at);
  const finalResponse = review.responses.find((r) => r.id === s.selected_response_id) ?? null;
  const chosen = finalResponse && !finalResponse.none_suitable ? chosenOf(finalResponse, review.concepts) : [];
  const rows = review.concepts.map((c) => ({
    ...c, files: c.files.map((f) => ({ file_id: f.file_id, name: f.file?.original_filename ?? f.original_filename ?? 'file', size: f.file?.size_bytes ?? f.size_bytes ?? 0, status: f.file?.status ?? 'quarantined' })),
  }));
  const reason = review.concepts.length < 2 ? 'Add at least two concepts.'
    : rows.some((c) => c.files.length === 0) ? 'Every concept needs at least one file.'
    : rows.some((c) => c.files.some((f) => f.status !== 'available')) ? 'Waiting for the security check on every file. Refresh in a moment.' : undefined;
  const developedFor = (conceptId: string) => review.developed.find((d) => d.developed_from_concept_id === conceptId);

  return (
    <div className="space-y-6">
      <Notice>Clients see: “{CONCEPT_NOTICE}” A concept selection is never an artwork approval.</Notice>
      {!published ? (
        <>
          <Card id="concepts">
            <CardTitle>Concepts <Badge tone="muted">Not visible to the client</Badge></CardTitle>
            {rows.length > 0 && <ol className="mb-4 space-y-3">{rows.map((c) => <ConceptEditor key={c.id} projectId={projectId} pkgId={pkgId} c={c} maxMb={maxUploadMb()} />)}</ol>}
            <h3 className="mb-2 text-sm font-semibold">Add a concept</h3>
            <AddConceptForm projectId={projectId} pkgId={pkgId} />
          </Card>
          <Card>
            <CardTitle>What the client can do</CardTitle>
            <ConceptSettingsForm projectId={projectId} pkgId={pkgId} locked={false}
              s={{ multiple: s.concept_allow_multiple, ranking: s.concept_allow_ranking, changes: s.concept_allow_changes, none: s.concept_allow_none, restricted: s.concept_final_restricted }} />
          </Card>
          <Card>
            <CardTitle>Publish</CardTitle>
            <PublishConceptsForm projectId={projectId} pkgId={pkgId} idempotencyKey={randomUUID()} ready={!reason} reason={reason} count={rows.length} />
          </Card>
        </>
      ) : (
        <>
          {finalResponse && (
            <Notice tone={finalResponse.none_suitable ? 'error' : 'success'}>
              {finalResponse.none_suitable ? 'Final decision: none of the concepts are suitable.' : `Selected direction: ${chosen.map((c) => `Concept ${c.label} — ${c.title}`).join(', ')}.`}
              {' '}By {finalResponse.submitter?.full_name ?? finalResponse.submitter?.email}.
            </Notice>
          )}
          <Card id="concepts">
            <CardTitle>Concepts presented</CardTitle>
            <ConceptGallery concepts={review.concepts} selected={new Set(chosen.map((c) => c.id))}
              footer={(c) => {
                const d = developedFor(c.id);
                return d
                  ? <Link href={`/admin/projects/${projectId}/proofs/${d.id}`} className="text-sm font-medium text-cherry-700 hover:underline">Developed: {d.title} →</Link>
                  : <DevelopConceptButton projectId={projectId} pkgId={pkgId} conceptId={c.id} label={c.label} />;
              }} />
          </Card>
          <Card id="responses">
            <CardTitle>Client responses {review.responses.length > 0 && <Badge>{review.responses.length}</Badge>}</CardTitle>
            <ConceptHistory responses={review.responses} concepts={review.concepts} />
          </Card>
          <Card>
            <CardTitle>Settings</CardTitle>
            <ConceptSettingsForm projectId={projectId} pkgId={pkgId} locked
              s={{ multiple: s.concept_allow_multiple, ranking: s.concept_allow_ranking, changes: s.concept_allow_changes, none: s.concept_allow_none, restricted: s.concept_final_restricted }} />
          </Card>
        </>
      )}
    </div>
  );
}
