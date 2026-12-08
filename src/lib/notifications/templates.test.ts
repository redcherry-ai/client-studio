import { describe, expect, it } from 'vitest';
import { invitationEmail, renderEventEmail } from './templates';

describe('email templates', () => {
  it('invitation contains the link, organisation and role, and escapes HTML', () => {
    const e = invitationEmail({
      organisationName: '<script>alert(1)</script> Ltd', role: 'client_manager',
      link: 'https://studio.example/invite/abc', expiresAt: '2026-12-07T00:00:00Z',
    });
    expect(e.subject).toContain('Red Cherry Client Studio');
    expect(e.text).toContain('https://studio.example/invite/abc');
    expect(e.text).toContain('Client Manager');
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
  });

  it('approval notification names client, proof, version, approver, type and NZ time, and carries no attachment', () => {
    const e = renderEventEmail('admin_artwork_approved', { project_title: 'Poster', project_id: 'p1', proof_package_id: 'k1', package_title: 'A-frame', version_number: 3,
      organisation_name: 'Tūī Coffee', approver_name: 'Mere Walker', approved_at: '2026-12-02T01:30:00Z' }, 'https://x')!;
    expect(e.subject).toBe('Artwork approved — Poster: A-frame v3');
    expect(e.text).toContain('Approval type: Client Approval');
    expect(e.text).toContain('2:30 pm (NZ time)');
    expect(e.text).toContain('https://x/admin/projects/p1/proofs/k1#approvals');
    expect(Object.keys(e)).toEqual(['subject', 'text', 'html']);
    const i = renderEventEmail('admin_internal_approval', { project_title: 'Poster', package_title: 'A-frame', version_number: 3, completes: false }, 'https://x')!;
    expect(i.subject).toBe('Red Cherry internal approval — Poster: A-frame v3');
    expect(i.text).toContain('Client sign-off is still required');
  });
  it('changes-requested email indicates annotated files; proof-ready email carries the short message', () => {
    expect(renderEventEmail('admin_changes_requested', { project_title: 'Poster', package_title: 'A-frame', version_number: 1, files: 2, annotated_files: 1 }, 'https://x')!.text)
      .toContain('Annotated files attached: yes (1) · other attachments: 1');
    const r = renderEventEmail('client_proof_ready', { project_title: 'Poster', project_id: 'p', proof_package_id: 'k', package_title: 'A-frame', version_number: 1, message: 'Prices are placeholders' }, 'https://x')!;
    expect(r.subject).toBe('Your Red Cherry artwork is ready for review — A-frame (Poster)');
    expect(r.text).toContain('Message from Red Cherry: Prices are placeholders');
  });
});

describe('Stage 2 event templates', () => {
  const templates = ['admin_new_job_request', 'admin_request_reply', 'client_request_info', 'client_request_accepted', 'client_request_declined',
    'client_project_created', 'client_documents_available', 'admin_client_upload', 'admin_upload_rejected', 'admin_client_message', 'admin_moodboard_changed',
    'client_proof_ready', 'client_proof_revised', 'admin_changes_requested', 'admin_feedback_comment', 'admin_artwork_approved', 'admin_internal_approval', 'client_approval_confirmed', 'client_website_launched', 'client_final_files_ready', 'admin_brand_asset_pending', 'client_concepts_ready', 'admin_concept_response', 'admin_diagnostics_corrected'];
  it.each(templates)('%s names the request/project, links into the portal and escapes HTML', (t) => {
    const e = renderEventEmail(t, { title: '<b>Spring</b> flyer', project_title: '<b>Spring</b> flyer', job_request_id: 'r1', project_id: 'p1', filename: 'x.pdf' }, 'https://studio.example');
    expect(e).not.toBeNull();
    expect(e!.subject).toContain('Spring');
    expect(e!.text).toMatch(/https:\/\/studio\.example\//);
    expect(e!.html).not.toContain('<b>Spring</b>');
  });
  it('mood board summary appears in the new-request email', () => {
    const e = renderEventEmail('admin_new_job_request', { title: 'Logo', organisation_name: 'Tūī', briefing_method: 'both', moodboard_items: 3, attachments: 2 }, 'https://s');
    expect(e!.text).toContain('Mood board: 3 inspiration items');
    expect(e!.text).toContain('Written brief + mood board');
  });
  it.each(['client_onboarding_assigned', 'admin_onboarding_completed'])('%s names the client and checklist, links into the portal and escapes HTML', (t) => {
    const e = renderEventEmail(t, { organisation_name: '<b>Spring</b> Co', checklist_name: '<i>Welcome</i>', organisation_id: 'o1', tasks: 3 }, 'https://studio.example');
    expect(e).not.toBeNull();
    expect(e!.text).toMatch(/https:\/\/studio\.example\/(onboarding|admin\/organisations\/o1#onboarding)/);
    expect(e!.text).toContain('Spring');
    expect(e!.html).not.toContain('<b>Spring</b>');
    expect(e!.html).not.toContain('<i>Welcome</i>');
  });
  it('storage warning says the level, links to the storage page and promises nothing is deleted', () => {
    const e = renderEventEmail('admin_storage_warning', { threshold: 85, percent: 86.2 }, 'https://s');
    expect(e!.subject).toBe('Storage at 85% of the allowance');
    expect(e!.text).toContain('86.2%');
    expect(e!.text).toContain('https://s/admin/storage');
    expect(e!.text).toContain('Nothing is deleted automatically');
  });
  it('review reminders link to the proof, give the date, and only approvers are asked to approve', () => {
    const base = { project_title: 'Café signage', project_id: 'p1', proof_package_id: 'k1', package_title: 'Menu board', version_number: 2, requested_review_date: '2026-12-01', days_overdue: 3 };
    const a = renderEventEmail('client_approval_reminder', base, 'https://s')!;
    const r = renderEventEmail('client_review_reminder', base, 'https://s')!;
    expect(a.subject).toBe('Reminder: Menu board v2 is waiting for your approval or changes (Café signage)');
    expect(r.subject).toBe('Reminder: Menu board v2 is waiting for your feedback (Café signage)');
    expect(a.text).toContain('https://s/projects/p1/proofs/k1');
    expect(a.text).toContain('3 days past the requested date');
    expect(a.text).toContain('1 Dec 2026');   // a calendar date never shifts a day (NZ daylight time is UTC+13)
    expect(renderEventEmail('client_proof_ready', { project_id: 'p1', proof_package_id: 'k1', version_number: 1, requested_review_date: '2026-12-31' }, 'https://s')!.text).toContain('31 Dec 2026');
    expect(r.text).not.toContain('you can approve it');
    expect(renderEventEmail('client_review_reminder', { ...base, package_title: '<b>x</b>' }, 'https://s')!.html).not.toContain('<b>x</b>');
  });
  it('unknown templates fall back to the generic email', () => expect(renderEventEmail('nope', {}, 'https://s')).toBeNull());
  it('proof emails say which version, never attach artwork, and link to the proofs section', () => {
    const e = renderEventEmail('client_proof_revised', { project_title: 'Café signage', project_id: 'p1', package_title: 'Menu board', version_number: 3, proof_type: 'artwork' }, 'https://s');
    expect(e!.subject).toBe('Your revised artwork is ready — Menu board v3 (Café signage)');
    expect(e!.text).toContain('version 3');
    expect(e!.text).toContain('https://s/projects/p1#proofs');
    expect(renderEventEmail('client_proof_ready', { project_id: 'p1', proof_package_id: 'k1', version_number: 1 }, 'https://s')!.text).toContain('https://s/projects/p1/proofs/k1');
    const site = renderEventEmail('client_proof_ready', { project_title: 'Website', project_id: 'p1', package_title: 'New site', version_number: 1, proof_type: 'website_preview' }, 'https://s');
    expect(site!.subject).toBe('Your Red Cherry website preview is ready for review — New site (Website)');
  });
});
