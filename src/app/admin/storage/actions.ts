'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/components/form';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export async function setAllowanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const gb = Number(String(formData.get('gb') ?? '').trim());
  if (!Number.isFinite(gb) || gb < 1 || gb > 100_000) return { message: 'Enter an allowance between 1 GB and 100,000 GB.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_storage_allowance', { p_bytes: Math.round(gb * 1024 ** 3) });
  if (error) return { message: 'Could not save the allowance.' };
  revalidatePath('/admin/storage');
  return { ok: true, message: 'Allowance saved. Warnings are checked against it at the next daily snapshot.' };
}
