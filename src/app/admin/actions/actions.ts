'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/dal';
import { loadAdminActions } from '@/lib/action-centre';
import { createClient } from '@/lib/supabase/server';

const KEY = /^[a-z_]{2,30}:[A-Za-z0-9_-]{1,64}$/;

/** Marks one item as seen. It stays in the list until the work itself is done. */
export async function markSeenAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const key = String(formData.get('key') ?? '');
  if (!KEY.test(key)) return;
  const supabase = await createClient();
  await supabase.rpc('mark_actions_seen', { p_keys: [key] });
  revalidatePath('/admin/actions');
}

/** Marks every item currently listed as seen. */
export async function markAllSeenAction(): Promise<void> {
  const me = await requireAdmin();
  const supabase = await createClient();
  const items = await loadAdminActions(supabase, me.id);
  const keys = items.filter((i) => i.isNew).map((i) => i.key).slice(0, 500);
  if (keys.length) await supabase.rpc('mark_actions_seen', { p_keys: keys });
  revalidatePath('/admin/actions');
}
