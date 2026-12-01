/**
 * Transactional email templates. Emails never contain design files or
 * confidential artwork — only a short summary and a link that requires
 * signing in to the portal.
 */
export type RenderedEmail = { subject: string; text: string; html: string };

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function layout(title: string, paragraphs: string[], cta?: { label: string; href: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(p)}</p>`).join('');
  const button = cta
    ? `<p style="margin:24px 0"><a href="${escapeHtml(cta.href)}" style="background:#c6012b;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">${escapeHtml(cta.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#6b6460">If the button does not work, copy this link into your browser:<br>${escapeHtml(cta.href)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f7f3f1;font-family:Helvetica,Arial,sans-serif;color:#2b2523">
<div style="max-width:560px;margin:0 auto;padding:32px 24px">
<p style="font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#c6012b;margin:0 0 24px">Red Cherry Client Studio</p>
<div style="background:#fff;border-radius:16px;padding:32px">
<h1 style="font-size:22px;font-weight:600;margin:0 0 20px">${escapeHtml(title)}</h1>${body}${button}
</div>
<p style="font-size:12px;color:#8a817c;margin:24px 0 0">Red Cherry Marketing &amp; Design · This is an automated message from your private client portal. Please do not reply with design files — upload them in the portal instead.</p>
</div></body></html>`;
}

const ROLE = { client_manager: 'Client Manager', client_contributor: 'Client Contributor' } as Record<string, string>;

export function invitationEmail(p: { organisationName: string; role: string; link: string; expiresAt: string }): RenderedEmail {
  const expires = new Intl.DateTimeFormat('en-NZ', { dateStyle: 'long', timeZone: 'Pacific/Auckland' }).format(new Date(p.expiresAt));
  const role = ROLE[p.role] ?? 'Client';
  const lines = [
    `You have been invited to join ${p.organisationName} on Red Cherry Client Studio as a ${role}.`,
    'Red Cherry Client Studio is the private portal where you can send creative requests, share files, review proofs and approve artwork.',
    `This invitation link is personal to you and expires on ${expires}. If you were not expecting it, you can ignore this email.`,
  ];
  return {
    subject: `You're invited to Red Cherry Client Studio — ${p.organisationName}`,
    text: `${lines.join('\n\n')}\n\nAccept your invitation: ${p.link}\n`,
    html: layout('Your invitation to Red Cherry Client Studio', lines, { label: 'Accept invitation', href: p.link }),
  };
}

export function adminArtworkApprovedEmail(p: {
  projectTitle: string; projectReference: string; versionNumber: number; link: string;
}): RenderedEmail {
  const lines = [
    `Artwork version ${p.versionNumber} for ${p.projectTitle} (${p.projectReference}) has been formally approved by a designated client approver.`,
    'Sign in to view the approval record, including the approver, timestamp and declaration.',
  ];
  return {
    subject: `Approved: ${p.projectTitle} v${p.versionNumber} (${p.projectReference})`,
    text: `${lines.join('\n\n')}\n\n${p.link}\n`,
    html: layout('Artwork approved', lines, { label: 'View in portal', href: p.link }),
  };
}

export function genericEmail(p: { subject: string; message: string; link: string }): RenderedEmail {
  return {
    subject: p.subject,
    text: `${p.message}\n\n${p.link}\n`,
    html: layout(p.subject, [p.message], { label: 'Open Red Cherry Client Studio', href: p.link }),
  };
}
