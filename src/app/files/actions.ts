'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/dal';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { uuid } from '@/lib/validation';

/**
 * Remove a file. Permission is decided by the database (`remove_file`): the
 * uploader before release / on their own draft, or an administrator. Only
 * after that succeeds does the server delete the stored object.
 */
export async function removeFileAction(fileId: string, revalidate?: string): Promise<{ ok: boolean; message?: string }> {
  await requireUser();
  const id = uuid.safeParse(fileId);
  if (!id.success) return { ok: false, message: 'File not found.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('remove_file', { p_file_id: id.data });
  if (error) return { ok: false, message: error.message === 'not_authorised' ? 'You can no longer remove this file.' : 'The file could not be removed.' };
  const loc = (data ?? [])[0] as { bucket: string; object_path: string } | undefined;
  if (loc) await createAdminClient().storage.from(loc.bucket).remove([loc.object_path]);
  if (revalidate?.startsWith('/')) revalidatePath(revalidate);
  return { ok: true };
}
