import { describe, expect, it } from 'vitest';
import { adminArtworkApprovedEmail, invitationEmail, renderEventEmail } from './templates';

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

  it('approval notification names the project and version but carries no attachment', () => {
    const e = adminArtworkApprovedEmail({ projectTitle: 'Poster', projectReference: 'RC-01001', versionNumber: 3, link: 'https://x/admin' });
    expect(e.subject).toBe('Approved: Poster v3 (RC-01001)');
    expect(Object.keys(e)).toEqual(['subject', 'text', 'html']);
  });
});

describe('Stage 2 event templates', () => {
  const templates = ['admin_new_job_request', 'admin_request_reply', 'client_request_info', 'client_request_accepted', 'client_request_declined',
    'client_project_created', 'client_documents_available', 'admin_client_upload', 'admin_upload_rejected', 'admin_client_message', 'admin_moodboard_changed'];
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
  it('unknown templates fall back to the generic email', () => expect(renderEventEmail('nope', {}, 'https://s')).toBeNull());
});
