import Link from 'next/link';
import { randomUUID } from 'node:crypto';
import { ConceptGallery, ConceptHistory, chosenOf } from '@/components/concepts';
import { PortalFrame } from '@/components/portal-frame';
import { ProofStatusBadge } from '@/components/proofs';
import { Card, CardTitle, Notice, PageHeader } from '@/components/ui';
import type { CurrentUser } from '@/lib/auth/dal';
import { CONCEPT_NOTICE, loadConceptReview } from '@/lib/concepts';
import { formatDateTime } from '@/lib/labels';
import type { ProofPackage } from '@/lib/proofs';
import type { createClient } from '@/lib/supabase/server';
import { ConceptResponseForm } from '../concept-form';

/** The client's view of a design concept selection review. */
export async function ClientConceptView({ supabase, user, pkg, sent }: {
  supabase: Awaited<ReturnType<typeof createClient>>; user: CurrentUser; pkg: ProofPackage; sent?: string;
}) {
  const id = pkg.project_id;
  const [{ data: project }, review, { data: perms }] = await Promise.all([
    supabase.from('projects').select('id, title, reference, status, organisation:organisations!inner(name)').eq('id', id).single(),
    loadConceptReview(supabase, pkg.id),
    supabase.from('artwork_approval_permissions').select('project_id, proof_package_id').eq('user_id', user.id).is('revoked_at', null),
  ]);
  if (!project || !review.settings) return null;
  const s = review.settings;
  const canFinal = !s.concept_final_restricted
    || (perms ?? []).some((p) => (p.project_id === null || p.project_id === id) && (p.proof_package_id === null || p.proof_package_id === pkg.id));
  const finalResponse = review.responses.find((r) => r.id === s.selected_response_id) ?? null;
  const chosen = finalResponse && !finalResponse.none_suitable ? chosenOf(finalResponse, review.concepts) : [];
  const closed = pkg.status === 'archived' || Boolean(s.concept_closed_at) || ['archived', 'completed', 'declined'].includes(project.status);
  const mine = review.responses.find((r) => r.submitted_by === user.id && r.kind === 'preference');

  return (
    <PortalFrame user={user}>
      <p className="mb-4 text-sm"><Link href={`/projects/${id}#proofs`} className="text-ink-soft hover:text-cherry-800">← {project.title}</Link></p>
      <PageHeader eyebrow={`${project.organisation.name} · ${project.reference} · Design concepts`} title={pkg.title}
        description={<span className="inline-flex flex-wrap items-center gap-2"><ProofStatusBadge status={pkg.status} />
          {s.concept_published_at && <span className="text-sm text-ink-soft">Shared {formatDateTime(s.concept_published_at)}</span>}</span>} />
      {pkg.description && <p className="-mt-4 mb-6 max-w-3xl whitespace-pre-wrap text-sm text-ink-soft">{pkg.description}</p>}
      {sent && <div className="mb-6"><Notice tone="success">{sent === 'final' ? 'Thank you — your selected direction has been sent to Red Cherry.' : 'Thank you — your preference has been sent to Red Cherry.'}</Notice></div>}
      {finalResponse && (
        <div className="mb-6"><Notice tone={finalResponse.none_suitable ? 'info' : 'success'}>
          {finalResponse.none_suitable ? 'Your organisation said none of these concepts are suitable. Red Cherry will be in touch.'
            : `Selected direction: ${chosen.map((c) => `Concept ${c.label} — ${c.title}`).join(', ')}. Red Cherry will develop it into artwork for you to review and approve.`}
        </Notice></div>
      )}

      <div className="space-y-6">
        <Card>
          <CardTitle>The concepts</CardTitle>
          <ConceptGallery concepts={review.concepts} selected={new Set(chosen.map((c) => c.id))} />
        </Card>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
          <Card id="respond">
            <CardTitle>{closed ? 'Selections are closed' : mine ? 'Change your response' : 'Your response'}</CardTitle>
            {closed
              ? <p className="text-sm text-ink-soft">{s.concept_closed_at ? 'Red Cherry has started developing the chosen concept. You will be able to review and approve the artwork itself.' : 'This review is closed.'}</p>
              : <ConceptResponseForm projectId={id} pkgId={pkg.id} idempotencyKey={randomUUID()} canFinal={canFinal} notice={CONCEPT_NOTICE}
                  concepts={review.concepts.map((c) => ({ id: c.id, label: c.label, title: c.title }))}
                  settings={{ multiple: s.concept_allow_multiple, ranking: s.concept_allow_ranking, changes: s.concept_allow_changes, none: s.concept_allow_none }} />}
            {!closed && !canFinal && <p className="mt-3 text-xs text-ink-faint">Your organisation’s designated approver makes the final selection; your preference helps them decide.</p>}
            {review.developed.filter((d) => d.status !== 'draft').map((d) => (
              <p key={d.id} className="mt-3 text-sm"><Link href={`/projects/${id}/proofs/${d.id}`} className="font-medium text-cherry-700 hover:underline">Review the developed artwork: {d.title} →</Link></p>
            ))}
          </Card>
          <Card id="responses">
            <CardTitle>Responses so far</CardTitle>
            <ConceptHistory responses={review.responses} concepts={review.concepts} />
          </Card>
        </div>
      </div>
    </PortalFrame>
  );
}
