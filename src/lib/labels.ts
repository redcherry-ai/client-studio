export const ROLE_LABELS = {
  client_manager: 'Client Manager',
  client_contributor: 'Client Contributor',
} as const;

export const PROJECT_STATUS_LABELS = {
  new_request: 'New Request',
  awaiting_information: 'Awaiting Information',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  awaiting_client_review: 'Awaiting Client Review',
  changes_requested: 'Changes Requested',
  awaiting_final_approval: 'Awaiting Final Approval',
  approved: 'Approved',
  completed: 'Completed',
  on_hold: 'On Hold',
  declined: 'Declined',
  archived: 'Archived',
  awaiting_review: 'Awaiting Review (retired)',
} as const;

export type ProjectStatus = keyof typeof PROJECT_STATUS_LABELS;

/** Statuses an administrator can choose in Stage 2 (the database enforces the rest). */
export const STAGE2_SELECTABLE_STATUSES: ProjectStatus[] = [
  'new_request', 'awaiting_information', 'accepted', 'in_progress', 'on_hold', 'completed', 'declined', 'archived',
];
/** Reserved for the Stage 3 proof-review and approval workflow. */
export const STAGE3_RESERVED_STATUSES: ProjectStatus[] = ['awaiting_client_review', 'changes_requested', 'awaiting_final_approval', 'approved'];

/** Statuses where the client is expected to act. */
export const CLIENT_ACTION_STATUSES: ProjectStatus[] = ['awaiting_information', 'awaiting_client_review', 'awaiting_final_approval'];
export const ACTIVE_STATUSES: ProjectStatus[] = [
  'new_request', 'awaiting_information', 'accepted', 'in_progress', 'awaiting_client_review', 'changes_requested',
  'awaiting_final_approval', 'approved', 'on_hold',
];
export const CLOSED_STATUSES: ProjectStatus[] = ['completed', 'declined', 'archived'];

export const CLIENT_ACTION_TEXT: Partial<Record<ProjectStatus, string>> = {
  awaiting_information: 'Red Cherry needs more information from you',
  awaiting_client_review: 'A proof is ready for your review',
  awaiting_final_approval: 'Artwork is waiting for final approval',
};

export const ADMIN_ACTION_TEXT: Partial<Record<ProjectStatus, string>> = {
  new_request: 'Review and plan',
  accepted: 'Schedule and start work',
  changes_requested: 'Make requested changes',
  approved: 'Prepare final deliverables',
};

export const PRIORITY_LABELS = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' } as const;
export type Priority = keyof typeof PRIORITY_LABELS;

export const REQUEST_STATUS_LABELS = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Under Review',
  awaiting_information: 'Awaiting Information',
  accepted: 'Accepted',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
} as const;
export type RequestStatus = keyof typeof REQUEST_STATUS_LABELS;

export const BRIEFING_METHOD_LABELS = { written: 'Written brief', moodboard: 'Visual mood board', both: 'Written brief + mood board' } as const;

export const FILE_CATEGORY_LABELS = {
  source: 'Client Source Files',
  request_attachment: 'Request Attachments',
  working_file: 'Red Cherry Working Files (Internal)',
  client_document: 'Client-Facing Documents',
  proof: 'Design Proofs',
  feedback: 'Feedback Attachments',
  deliverable: 'Final Deliverables',
  message_attachment: 'Discussion Attachments',
  moodboard_image: 'Mood Board Images',
} as const;
export type FileCategory = keyof typeof FILE_CATEGORY_LABELS;

export function statusTone(status: string): 'neutral' | 'attention' | 'progress' | 'success' | 'muted' {
  switch (status) {
    case 'awaiting_information':
    case 'awaiting_client_review':
    case 'awaiting_final_approval':
    case 'changes_requested':
    case 'submitted':
      return 'attention';
    case 'in_progress':
    case 'accepted':
    case 'awaiting_review':
    case 'under_review':
    case 'new_request':
      return 'progress';
    case 'approved':
    case 'completed':
      return 'success';
    case 'archived':
    case 'on_hold':
    case 'declined':
    case 'withdrawn':
    case 'draft':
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

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 2 : 1)} GB`;
}
