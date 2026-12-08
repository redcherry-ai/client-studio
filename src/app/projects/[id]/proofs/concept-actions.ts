'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/components/form';
import { requireUser } from '@/lib/auth/dal';
import { conceptError } from '@/lib/concepts';
import { kickOutbox } from '@/lib/notifications/kick';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

const ok = (...v: string[]) => v.every((x) => uuid.safeParse(x).success);
const text = (f: FormData, k: string, max: number) => String(f.get(k) ?? '').trim().slice(0, max);

/** A preference or the final selection. The database validates it against Red Cherry's settings and keeps every earlier response. */
export async function submitConceptAction(projectId: string, pkgId: string, conceptIds: string[], idempotencyKey: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (user.isAdmin) return { message: conceptError('concept_not_authorised') };
  if (!ok(projectId, pkgId, idempotencyKey, ...conceptIds) || conceptIds.length > 26) return { message: 'Invalid request.' };
  const kind = formData.get('kind') === 'final' ? 'final' : 'preference';
  const none = formData.get('none') === 'on';
  const single = formData.get('pref');
  const items = conceptIds.map((id) => {
    const rank = Number(formData.get(`rank_${id}`) || 0);
    return {
      concept_id: id,
      preferred: !none && (single === id || formData.get(`pref_${id}`) === 'on'),
      rank: rank >= 1 && rank <= 26 ? rank : null,
      likes: text(formData, `likes_${id}`, 2000), dislikes: text(formData, `dislikes_${id}`, 2000), changes: text(formData, `changes_${id}`, 2000),
    };
  });
  const supabase = await createClient();
  const { error } = await supabase.rpc('submit_concept_response', {
    p_package_id: pkgId, p_kind: kind, p_items: items as never, p_idempotency_key: idempotencyKey,
    p_none_suitable: none, p_reason: text(formData, 'reason', 4000), p_combination_note: text(formData, 'combination', 4000),
  });
  if (error) return { message: conceptError(error.message) };
  kickOutbox();
  revalidatePath(`/projects/${projectId}/proofs/${pkgId}`);
  redirect(`/projects/${projectId}/proofs/${pkgId}?sent=${kind}#responses`);
}
