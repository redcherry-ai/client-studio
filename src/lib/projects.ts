import 'server-only';
import type { createClient } from '@/lib/supabase/server';
import { ADMIN_ACTION_TEXT, CLIENT_ACTION_STATUSES, CLIENT_ACTION_TEXT, CLOSED_STATUSES, FILE_CATEGORY_LABELS, PROJECT_STATUS_LABELS, type ProjectStatus } from '@/lib/labels';

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ProjectFile = {
  id: string; original_filename: string; size_bytes: number; status: string; scan_status: string; category: string;
  client_visible: boolean; created_at: string; message_id: string | null; uploaded_by: string;
  uploader: { full_name: string | null; email: string; is_admin: boolean } | null;
};

/** Everything on a project page, loaded AS THE CURRENT USER (RLS decides what is visible). */
export async function loadProject(supabase: Supabase, id: string, opts: { admin: boolean }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data: project } = await supabase.from('projects')
    .select('*, organisation:organisations!inner(id, name), category:project_categories(id, name), assignee:profiles!projects_assigned_admin_id_fkey(full_name, email), source:job_requests!projects_source_request_fk(id, title)')
    .eq('id', id).maybeSingle();
  if (!project) return null;

  const [files, messages, activity, board, notes, members] = await Promise.all([
    supabase.from('project_files')
      .select('id, original_filename, size_bytes, status, scan_status, category, client_visible, created_at, message_id, uploaded_by, uploader:profiles!project_files_uploaded_by_fkey(full_name, email, is_admin)')
      .eq('project_id', id).neq('status', 'deleted').neq('category', 'moodboard_image').order('created_at', { ascending: false }),
    supabase.from('project_messages')
      .select('id, body, created_at, author_id, author:profiles!project_messages_author_id_fkey(full_name, email, is_admin)')
      .eq('project_id', id).order('created_at'),
    supabase.from('activity_events')
      .select('id, event_type, metadata, created_at, client_visible, actor:profiles(full_name, email, is_admin)')
      .eq('project_id', id).order('created_at', { ascending: false }).limit(opts.admin ? 80 : 40),
    supabase.from('project_moodboards')
      .select('id, title, status, submitted_at, last_revised_at, job_request_id, items:moodboard_items(id, item_type, project_file_id, external_url, caption, likes_notes, dislikes_notes, sort_order, created_at, updated_at, removed_at, file:project_files(status, original_filename))')
      .eq('project_id', id).maybeSingle(),
    opts.admin ? supabase.from('internal_notes').select('id, body, created_at, author:profiles!internal_notes_author_id_fkey(full_name, email)').eq('project_id', id).order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    opts.admin ? supabase.from('project_memberships').select('user_id, user:profiles!project_memberships_user_id_fkey(full_name, email)').eq('project_id', id)
      : Promise.resolve({ data: [] as never[] }),
  ]);

  return {
    project,
    files: (files.data ?? []) as unknown as ProjectFile[],
    messages: messages.data ?? [],
    activity: (activity.data ?? []).filter((a) => !a.event_type.endsWith('.update') && !a.event_type.endsWith('.insert') || opts.admin),
    board: board.data,
    notes: notes.data ?? [],
    members: members.data ?? [],
  };
}

export type LoadedProject = NonNullable<Awaited<ReturnType<typeof loadProject>>>;

const md = (m: unknown, k: string) => ((m ?? {}) as Record<string, unknown>)[k];

/** Plain-English activity text. Clients only ever receive client-visible events (RLS). */
export function activityText(eventType: string, metadata: unknown): string | null {
  const name = String(md(metadata, 'filename') ?? 'a file');
  switch (eventType) {
    case 'project.created': return 'Project created';
    case 'job_request.accepted': return 'Job request accepted';
    case 'project.status_changed': {
      const to = String(md(metadata, 'to') ?? '');
      return to === 'completed' ? 'Project completed' : `Status changed to ${PROJECT_STATUS_LABELS[to as ProjectStatus] ?? to}`;
    }
    case 'file.added': return `File added: ${name}`;
    case 'file.shared': return `File shared with the client: ${name}`;
    case 'file.hidden': return `File made internal: ${name}`;
    case 'file.removed': return `File removed: ${name}`;
    case 'file.downloaded': return `Downloaded: ${name}`;
    case 'file.infected': return `Upload rejected by virus scan: ${name}`;
    case 'file.invalid': return `Upload rejected (content did not match type): ${name}`;
    case 'moodboard.revised': return 'Mood board updated by the client';
    case 'proof.published': {
      const n = Number(md(metadata, 'version_number') ?? 1);
      const what = md(metadata, 'proof_type') === 'website_preview' ? 'Website preview' : 'Proof';
      return `${what} “${String(md(metadata, 'package_title') ?? '')}” ${n > 1 ? `version ${n} ` : ''}published for review`;
    }
    case 'feedback.submitted': {
      const n = md(metadata, 'version_number');
      return `${md(metadata, 'kind') === 'change_request' ? 'Changes requested on' : 'Comment on'} “${String(md(metadata, 'package_title') ?? '')}”${n ? ` version ${n}` : ''}`;
    }
    case 'feedback.status_changed': {
      const to = String(md(metadata, 'to') ?? '');
      const label = { acknowledged: 'acknowledged', in_progress: 'in progress', resolved: 'resolved' }[to] ?? to;
      return `Feedback on “${String(md(metadata, 'package_title') ?? '')}” marked ${label}`;
    }
    case 'concepts.published': return `Design concepts “${String(md(metadata, 'package_title') ?? '')}” published (${String(md(metadata, 'concepts') ?? '')} concepts)`;
    case 'concepts.preference':
    case 'concepts.selected': {
      const picked = (md(metadata, 'preferred') as string[] | undefined) ?? [];
      const final = eventType === 'concepts.selected';
      if (md(metadata, 'none_suitable')) return final ? 'Final decision: none of the concepts are suitable' : 'Concept feedback: none suitable';
      return `${final ? 'Direction selected' : 'Concept preference'}: Concept ${picked.join(', ')}${md(metadata, 'replaces') ? ' (changed)' : ''}`;
    }
    case 'concepts.developed': return `Concept ${String(md(metadata, 'concept_label') ?? '')} developed into an artwork proof`;
    case 'feedback.diagnostics_corrected': return `Device details corrected on feedback for “${String(md(metadata, 'package_title') ?? '')}”`;
    case 'approval.certificate_downloaded': return `Approval certificate downloaded (version ${String(md(metadata, 'version_number') ?? '')})`;
    case 'storage.threshold_reached': return `Storage passed the ${String(md(metadata, 'threshold') ?? '')}% warning level`;
    case 'storage.allowance_changed': return 'Storage allowance changed';
    case 'proof.reminder_sent': return md(metadata, 'kind') === 'manual' ? 'Review reminder sent by Red Cherry' : 'Review reminder sent';
    case 'reminders.defaults_changed': return 'Review reminder defaults changed';
    case 'reminders.proof_changed': return 'Review reminder settings changed for a proof';
    case 'onboarding.assigned': return `Getting-started checklist added: “${String(md(metadata, 'name') ?? '')}”`;
    case 'onboarding.completed': return `Getting-started checklist completed: “${String(md(metadata, 'name') ?? '')}”`;
    case 'onboarding.task_done': return `Onboarding item done: ${String(md(metadata, 'title') ?? '')}`;
    case 'onboarding.task_skipped': return `Onboarding item marked not applicable: ${String(md(metadata, 'title') ?? '')}`;
    case 'onboarding.task_open': return `Onboarding item reopened: ${String(md(metadata, 'title') ?? '')}`;
    case 'feedback.amended': return 'The client added to their feedback';
    case 'artwork.approved': {
      const t = md(metadata, 'package_title');
      return t ? `“${String(t)}” version ${String(md(metadata, 'version_number') ?? '')} approved` : 'Artwork approved';
    }
    case 'proof.final_files': return `Final files sent for “${String(md(metadata, 'package_title') ?? '')}” (${String(md(metadata, 'files') ?? '')})`;
    case 'artwork.internal_approval': return `Approved by Red Cherry: “${String(md(metadata, 'package_title') ?? '')}” version ${String(md(metadata, 'version_number') ?? '')}`;
    case 'website.launch_status': {
      const to = String(md(metadata, 'to') ?? '');
      return to === 'launched' ? `Website launched: ${String(md(metadata, 'live_url') ?? '')}` : to === 'ready_for_launch' ? 'Website marked ready for launch' : 'Website marked not ready for launch';
    }
    case 'artwork.approval_recorded': return `Client approval${md(metadata, 'package_title') ? ` of “${String(md(metadata, 'package_title'))}”` : ''} recorded by Red Cherry (${String(md(metadata, 'channel') ?? '')})`;
    case 'projects.update': {
      const changes = Object.keys((md(metadata, 'changes') ?? {}) as object).filter((k) => k !== 'status');
      return changes.length ? `Project details updated (${changes.join(', ').replaceAll('_', ' ')})` : null;
    }
    case 'project_memberships.insert': return 'Team member added to the project';
    case 'project_memberships.delete': return 'Team member removed from the project';
    default: return null;
  }
}

export const fileGroupLabel = (category: string) => FILE_CATEGORY_LABELS[category as keyof typeof FILE_CATEGORY_LABELS] ?? category;

export type WaitingOn = 'red_cherry' | 'client' | null;

/**
 * "Waiting on" marker (decision #23): worked out automatically from status and
 * recent client activity — no manual status upkeep.
 */
export function waitingOn(p: {
  status: string; lastMessageFromClient: boolean; newClientUpload: boolean;
  /** Proof package statuses on the project (Stage 3). */
  proofStatuses?: string[];
}): { who: WaitingOn; action: string | null } {
  const status = p.status as ProjectStatus;
  const proofs = p.proofStatuses ?? [];
  if (CLOSED_STATUSES.includes(status) || status === 'on_hold') return { who: null, action: null };
  if (p.lastMessageFromClient) return { who: 'red_cherry', action: 'Reply to client message' };
  if (p.newClientUpload) return { who: 'red_cherry', action: 'Review new client upload' };
  if (proofs.includes('changes_requested')) return { who: 'red_cherry', action: 'Revise the proof (changes requested)' };
  if (proofs.includes('awaiting_client_review')) return { who: 'client', action: 'Review and approve the proof' };
  if (CLIENT_ACTION_STATUSES.includes(status)) return { who: 'client', action: CLIENT_ACTION_TEXT[status] ?? null };
  return { who: 'red_cherry', action: ADMIN_ACTION_TEXT[status] ?? (status === 'in_progress' ? 'Design work under way' : null) };
}
