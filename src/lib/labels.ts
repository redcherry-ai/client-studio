export const ROLE_LABELS = {
  client_manager: 'Client Manager',
  client_contributor: 'Client Contributor',
} as const;

export const PROJECT_STATUS_LABELS = {
  new_request: 'New Request',
  awaiting_review: 'Awaiting Red Cherry Review',
  in_progress: 'In Progress',
  awaiting_client_feedback: 'Awaiting Client Feedback',
  changes_requested: 'Changes Requested',
  awaiting_final_approval: 'Awaiting Final Approval',
  approved: 'Approved',
  completed: 'Completed',
  archived: 'Archived',
} as const;

export type ProjectStatus = keyof typeof PROJECT_STATUS_LABELS;

/** Statuses where the client is expected to act. */
export const CLIENT_ACTION_STATUSES: ProjectStatus[] = ['awaiting_client_feedback', 'awaiting_final_approval'];
export const ACTIVE_STATUSES: ProjectStatus[] = [
  'new_request', 'awaiting_review', 'in_progress', 'awaiting_client_feedback', 'changes_requested', 'awaiting_final_approval',
];

export function statusTone(status: string): 'neutral' | 'attention' | 'progress' | 'success' | 'muted' {
  switch (status) {
    case 'awaiting_client_feedback':
    case 'awaiting_final_approval':
    case 'changes_requested':
      return 'attention';
    case 'in_progress':
    case 'awaiting_review':
    case 'new_request':
      return 'progress';
    case 'approved':
    case 'completed':
      return 'success';
    case 'archived':
      return 'muted';
    default:
      return 'neutral';
  }
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Pacific/Auckland' })
    .format(new Date(value));
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-NZ', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Pacific/Auckland',
  }).format(new Date(value));
}

/** Request-time helpers (kept out of component bodies). */
export function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}
export function isPast(value: string): boolean {
  return new Date(value).getTime() <= Date.now();
}
