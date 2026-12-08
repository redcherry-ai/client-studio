import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const FIELD_TYPES = {
  short_text: 'Short text', long_text: 'Long text', number: 'Number', date: 'Date', dropdown: 'Dropdown',
  multiple_choice: 'Multiple choice', checkbox: 'Checkbox', url: 'Website address', file_upload: 'File upload',
  colour: 'Colour', heading: 'Section heading', explanation: 'Explanatory text',
} as const;
export type FieldType = keyof typeof FIELD_TYPES;

export type BriefField = {
  key: string; type: FieldType; label: string; help_text?: string | null; required: boolean; visual_optional: boolean; options: string[];
};
export type BriefAnswers = Record<string, unknown>;

/** Templates the client may choose for a category (its own, else the General fallback). */
export async function templatesForCategory(supabase: Supabase, categoryId: string | null) {
  const { data } = await supabase.from('brief_templates')
    .select('id, name, description, is_fallback, current_version_id, categories:brief_template_categories(category_id)')
    .eq('status', 'published').order('name');
  const all = data ?? [];
  const linked = all.filter((t) => (t.categories ?? []).some((c) => c.category_id === categoryId));
  return linked.length ? linked : all.filter((t) => t.is_fallback);
}

/** The questions and answers for a request: live while a draft, the frozen snapshot once submitted. */
export async function loadRequestBrief(supabase: Supabase, request: { id: string; status: string; category_id: string | null; brief_template_version_id: string | null; submitted_snapshot: unknown }) {
  const snap = (request.submitted_snapshot as { brief?: { template_name: string; version_number: number; questions: BriefField[]; answers: BriefAnswers } | null } | null)?.brief;
  if (request.status !== 'draft' && snap) {
    return { templateName: snap.template_name, versionNumber: snap.version_number, fields: snap.questions ?? [], answers: snap.answers ?? {}, templateId: null as string | null, versionId: null as string | null };
  }
  const options = request.status === 'draft' ? await templatesForCategory(supabase, request.category_id) : [];
  const versionId = request.brief_template_version_id ?? (options.length === 1 ? options[0].current_version_id : null);
  const [{ data: version }, { data: resp }] = await Promise.all([
    versionId ? supabase.from('brief_template_versions').select('id, template_id, name, version_number, fields').eq('id', versionId).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('job_request_brief_responses').select('answers').eq('job_request_id', request.id).maybeSingle(),
  ]);
  return {
    templateName: version?.name ?? null, versionNumber: version?.version_number ?? null,
    fields: ((version?.fields ?? []) as BriefField[]), answers: ((resp?.answers ?? {}) as BriefAnswers),
    templateId: version?.template_id ?? null, versionId: version?.id ?? null, options,
  };
}

export function answerText(field: BriefField, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (field.type === 'checkbox') return value === true ? 'Yes' : 'No';
  if (Array.isArray(value)) return field.type === 'file_upload' ? `${value.length} file${value.length === 1 ? '' : 's'}` : value.join(', ');
  if (field.type === 'date') {
    const d = new Date(`${String(value)}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Pacific/Auckland' });
  }
  return String(value);
}

export function briefError(code: string | undefined, detail?: string | null): string {
  switch (code) {
    case 'invalid_brief_answer': return detail ? `Please check your answer to “${detail}”.` : 'One of the answers is not in the expected format.';
    case 'template_not_available': return 'That brief is not available for this type of work.';
    case 'not_authorised': return 'This request can no longer be edited.';
    case 'template_has_no_questions': return 'Add at least one question before publishing.';
    case 'template_field_needs_options': return detail ? `“${detail}” needs at least two choices.` : 'Choice questions need at least two options.';
    default: return 'That could not be saved. Please try again.';
  }
}
