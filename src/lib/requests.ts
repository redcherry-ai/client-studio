import 'server-only';
import type { createClient } from '@/lib/supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type RequestFile = {
  id: string; original_filename: string; size_bytes: number; status: string; scan_status: string;
  category: string; created_at: string; uploaded_by: string;
};
export type BoardItem = {
  id: string; item_type: 'uploaded_image' | 'external_link'; project_file_id: string | null; external_url: string | null;
  caption: string | null; likes_notes: string | null; dislikes_notes: string | null; sort_order: number;
  created_at: string; updated_at: string; removed_at: string | null;
  file: { status: string; original_filename: string } | null;
};
export type Board = {
  id: string; title: string; description: string | null; status: 'draft' | 'submitted' | 'archived';
  submitted_at: string | null; last_revised_at: string | null; project_id: string | null; items: BoardItem[];
};

/** Loads a request and everything attached to it, AS THE CURRENT USER (RLS applies). */
export async function loadRequest(supabase: Supabase, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: request } = await supabase.from('job_requests')
    .select('*, category:project_categories(id, name), organisation:organisations!inner(id, name), requester:profiles!job_requests_submitted_by_fkey(full_name, email)')
    .eq('id', id).maybeSingle();
  if (!request) return null;

  const [files, board, updates, reused, source] = await Promise.all([
    supabase.from('project_files')
      .select('id, original_filename, size_bytes, status, scan_status, category, created_at, uploaded_by')
      .eq('job_request_id', id).neq('status', 'deleted').order('created_at'),
    supabase.from('project_moodboards')
      .select('id, title, description, status, submitted_at, last_revised_at, project_id, items:moodboard_items(id, item_type, project_file_id, external_url, caption, likes_notes, dislikes_notes, sort_order, created_at, updated_at, removed_at, file:project_files(status, original_filename))')
      .eq('job_request_id', id).maybeSingle(),
    supabase.from('job_request_updates')
      .select('id, kind, body, created_at, author:profiles(full_name, email, is_admin)')
      .eq('job_request_id', id).order('created_at'),
    supabase.from('job_request_file_references').select('file:project_files(id, original_filename, size_bytes, status)').eq('job_request_id', id),
    request.duplicated_from_request_id
      ? supabase.from('job_requests').select('id, title').eq('id', request.duplicated_from_request_id).maybeSingle()
      : request.duplicated_from_project_id
        ? supabase.from('projects').select('id, title').eq('id', request.duplicated_from_project_id).maybeSingle()
        : Promise.resolve({ data: null }),
  ]);

  const items = ((board.data?.items ?? []) as unknown as BoardItem[]).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  return {
    request,
    attachments: ((files.data ?? []) as RequestFile[]).filter((f) => f.category !== 'moodboard_image'),
    board: board.data ? ({ ...(board.data as unknown as Board), items }) : null,
    updates: updates.data ?? [],
    /** Files reused from an earlier request ("request similar work"), by reference. */
    reusedFiles: (reused.data ?? []).map((r) => r.file).filter(Boolean) as unknown as Array<{ id: string; original_filename: string; size_bytes: number; status: string }>,
    /** Where a repeat request was copied from (null if the person can no longer see it). */
    copiedFrom: source.data ? { ...(source.data as { id: string; title: string }), kind: request.duplicated_from_request_id ? 'request' as const : 'project' as const } : null,
  };
}

export type LoadedRequest = NonNullable<Awaited<ReturnType<typeof loadRequest>>>;

/** Which required items are still missing (mirrors submit_job_request). */
export function missingForSubmit(r: LoadedRequest, briefMissing: string[] = []): Array<{ step: 'details' | 'questions' | 'brief' | 'files'; label: string }> {
  const q = r.request;
  const out: Array<{ step: 'details' | 'questions' | 'brief' | 'files'; label: string }> = [];
  if (!q.title || q.title.trim().length < 2) out.push({ step: 'details', label: 'Project name' });
  if (!q.category_id) out.push({ step: 'details', label: 'Type of design work' });
  if (!q.deliverables?.trim()) out.push({ step: 'details', label: 'Requested deliverables' });
  if (!q.intended_use?.trim()) out.push({ step: 'details', label: 'How the artwork will be used' });
  const activeItems = r.board?.items.filter((i) => !i.removed_at).length ?? 0;
  if (q.briefing_method !== 'moodboard' && (q.description?.trim().length ?? 0) < 30) out.push({ step: 'brief', label: 'Written description (a couple of sentences)' });
  if (q.briefing_method !== 'written' && activeItems < 1) out.push({ step: 'brief', label: 'At least one mood board image or link' });
  for (const label of briefMissing) out.push({ step: 'questions', label });
  if (r.attachments.some((f) => f.status === 'pending_upload')) out.push({ step: 'files', label: 'Finish or remove uploads in progress' });
  return out;
}
