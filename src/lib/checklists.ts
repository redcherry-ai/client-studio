import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** An item frozen into a published checklist version. */
export type ChecklistItem = { key: string; label: string; notes: string | null; required: boolean; allow_na: boolean; na_reason_required: boolean };
export type ChecklistVersion = { id: string; name: string; version_number: number; audience: 'client' | 'internal'; items: ChecklistItem[] };
/** A stored response, as recorded with an approval. */
export type ChecklistResponse = { key: string; label: string; required: boolean; response: 'checked' | 'na' | 'unchecked'; reason: string | null };

export const CHECKLIST_DISCLAIMER =
  'This checklist helps make sure the important things have been looked at. It is not a substitute for technical preflight, regulatory compliance assessment or professional quality assurance.';

export async function loadChecklistVersion(supabase: Supabase, id: string | null | undefined): Promise<ChecklistVersion | null> {
  if (!id) return null;
  const { data } = await supabase.from('approval_checklist_versions').select('id, name, version_number, audience, items').eq('id', id).maybeSingle();
  return (data as unknown as ChecklistVersion | null) ?? null;
}

/** Form fields cl_<key> ("checked" | "na") and cl_<key>_reason → the object the approval functions validate. */
export function readChecklist(formData: FormData): Record<string, { value: string; reason?: string }> | null {
  const out: Record<string, { value: string; reason?: string }> = {};
  for (const [name, value] of formData.entries()) {
    const m = /^cl_(item_\d{1,3})$/.exec(name);
    if (!m || (value !== 'checked' && value !== 'na')) continue;
    out[m[1]] = { value, reason: String(formData.get(`cl_${m[1]}_reason`) ?? '').trim().slice(0, 500) || undefined };
  }
  return Object.keys(out).length ? out : null;
}

export function checklistError(code: string | undefined, detail?: string | null): string | null {
  const item = detail ? `“${detail}”` : 'every required item';
  switch (code) {
    case 'checklist_incomplete': return `Please confirm ${item} on the checklist first.`;
    case 'checklist_reason_required': return `Please say why ${item} is not applicable.`;
    case 'checklist_na_not_allowed': return `${detail ? item : 'That item'} cannot be marked not applicable.`;
    case 'checklist_invalid': return 'The checklist could not be read. Please reload the page and try again.';
    case 'checklist_has_no_items': return 'Add at least one item before publishing.';
    default: return null;
  }
}
