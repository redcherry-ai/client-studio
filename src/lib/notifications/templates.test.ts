import { describe, expect, it } from 'vitest';
import { adminArtworkApprovedEmail, invitationEmail } from './templates';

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
