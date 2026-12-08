import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const CONCEPT_NOTICE = 'Select your preferred creative direction. This is not final approval for production.';

export type ConceptFile = {
  file_id: string; sort_order: number; original_filename: string | null; size_bytes: number | null; sha256: string | null;
  file: { original_filename: string; size_bytes: number; status: string; scan_status: string } | null;
};
export type Concept = {
  id: string; label: string; title: string; description: string | null; rationale: string | null; reference_note: string | null; sort_order: number;
  files: ConceptFile[];
};
export type ConceptResponseItem = { concept_id: string; preferred: boolean; rank: number | null; likes: string | null; dislikes: string | null; changes: string | null };
export type ConceptResponse = {
  id: string; kind: 'preference' | 'final'; none_suitable: boolean; reason: string | null; combination_note: string | null; supersedes_id: string | null;
  created_at: string; submitted_by: string; submitter: { full_name: string | null; email: string } | null; items: ConceptResponseItem[];
};
export type ConceptSettings = {
  concept_allow_multiple: boolean; concept_allow_ranking: boolean; concept_allow_changes: boolean; concept_allow_none: boolean;
  concept_final_restricted: boolean; concept_published_at: string | null; concept_closed_at: string | null; selected_response_id: string | null;
};

export async function loadConceptReview(supabase: Supabase, pkgId: string) {
  const [{ data: settings }, { data: concepts }, { data: responses }] = await Promise.all([
    supabase.from('proof_packages').select('concept_allow_multiple, concept_allow_ranking, concept_allow_changes, concept_allow_none, concept_final_restricted, concept_published_at, concept_closed_at, selected_response_id').eq('id', pkgId).single(),
    supabase.from('design_concepts')
      .select('id, label, title, description, rationale, reference_note, sort_order, files:design_concept_files(file_id, sort_order, original_filename, size_bytes, sha256, file:project_files(original_filename, size_bytes, status, scan_status))')
      .eq('proof_package_id', pkgId).order('sort_order').order('label'),
    supabase.from('concept_responses')
      .select('id, kind, none_suitable, reason, combination_note, supersedes_id, created_at, submitted_by, submitter:profiles!concept_responses_submitted_by_fkey(full_name, email), items:concept_response_items(concept_id, preferred, rank, likes, dislikes, changes)')
      .eq('proof_package_id', pkgId).order('created_at', { ascending: false }),
  ]);
  const list = ((concepts ?? []) as unknown as Concept[]).map((c) => ({ ...c, files: [...c.files].sort((a, b) => a.sort_order - b.sort_order) }));
  const ids = list.map((c) => c.id);
  const { data: developed } = ids.length
    ? await supabase.from('proof_packages').select('id, title, status, developed_from_concept_id').in('developed_from_concept_id', ids)
    : { data: [] as Array<{ id: string; title: string; status: string; developed_from_concept_id: string | null }> };
  return {
    settings: settings as ConceptSettings | null,
    concepts: list,
    responses: (responses ?? []) as unknown as ConceptResponse[],
    developed: developed ?? [],
  };
}

export function conceptError(code: string | undefined): string {
  switch (code) {
    case 'concept_choose_one': return 'Choose the concept you prefer (or say none are suitable, if that option is offered).';
    case 'concept_only_one': return 'Please choose just one concept.';
    case 'concept_ranking_not_allowed': return 'Ranking is not used for these concepts.';
    case 'concept_rank_invalid': return 'Give each concept a different rank.';
    case 'concept_changes_not_allowed': return 'Change requests are not open for these concepts.';
    case 'concept_none_not_allowed': return 'Please choose one of the concepts.';
    case 'concept_none_with_preference': return 'You said none are suitable, so untick the concepts you chose (or untick “none are suitable”).';
    case 'concept_final_not_authorised': return 'Only your organisation’s designated approver can make the final selection. You can still share your preference.';
    case 'concept_not_authorised': return 'You are not able to respond to these concepts.';
    case 'concept_review_closed': return 'Red Cherry has already started developing a concept, so selections are closed.';
    case 'concepts_need_two': return 'Add at least two concepts before publishing.';
    case 'concept_without_files': return 'Every concept needs at least one file.';
    case 'files_not_ready': return 'Every file must finish its security check before publishing. Refresh in a moment and try again.';
    case 'concepts_published': return 'The concepts have been published and can no longer be changed.';
    case 'file_not_in_project': return 'That file cannot be added to this concept.';
    default: return 'That could not be done. Please try again.';
  }
}
