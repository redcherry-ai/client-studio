import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const { waitingOn, activityText } = await import('./projects');

describe('"Waiting on" marker', () => {
  const base = { lastMessageFromClient: false, newClientUpload: false };
  it('client statuses wait on the client', () => expect(waitingOn({ ...base, status: 'awaiting_information' }).who).toBe('client'));
  it('a client reply moves the ball back to Red Cherry', () =>
    expect(waitingOn({ status: 'awaiting_information', lastMessageFromClient: true, newClientUpload: false })).toEqual({ who: 'red_cherry', action: 'Reply to client message' }));
  it('new client uploads need review', () => expect(waitingOn({ ...base, status: 'in_progress', newClientUpload: true }).action).toBe('Review new client upload'));
  it('active work waits on Red Cherry', () => expect(waitingOn({ ...base, status: 'accepted' }).who).toBe('red_cherry'));
  it('closed and on-hold projects wait on no one', () => {
    for (const s of ['completed', 'archived', 'declined', 'on_hold']) expect(waitingOn({ ...base, status: s }).who).toBeNull();
  });
});

describe('activity text', () => {
  it('describes client-relevant events', () => {
    expect(activityText('project.status_changed', { to: 'completed' })).toBe('Project completed');
    expect(activityText('project.status_changed', { to: 'in_progress' })).toBe('Status changed to In Progress');
    expect(activityText('file.added', { filename: 'logo.ai' })).toBe('File added: logo.ai');
    expect(activityText('job_request.accepted', {})).toBe('Job request accepted');
  });
  it('ignores unknown or noisy events', () => expect(activityText('something.else', {})).toBeNull());
  it('proofs: changes requested waits on Red Cherry, awaiting review waits on the client', () => {
    const base = { lastMessageFromClient: false, newClientUpload: false };
    expect(waitingOn({ ...base, status: 'in_progress', proofStatuses: ['awaiting_client_review', 'changes_requested'] })).toEqual({ who: 'red_cherry', action: 'Revise the proof (changes requested)' });
    expect(waitingOn({ ...base, status: 'in_progress', proofStatuses: ['approved', 'awaiting_client_review'] })).toEqual({ who: 'client', action: 'Review and approve the proof' });
    expect(waitingOn({ ...base, status: 'in_progress', lastMessageFromClient: true, proofStatuses: ['awaiting_client_review'] }).who).toBe('red_cherry');
  });
});
