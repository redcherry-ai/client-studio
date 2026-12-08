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

export function genericEmail(p: { subject: string; message: string; link: string }): RenderedEmail {
  return {
    subject: p.subject,
    text: `${p.message}\n\n${p.link}\n`,
    html: layout(p.subject, [p.message], { label: 'Open Red Cherry Client Studio', href: p.link }),
  };
}

// ---------------------------------------------------------------------------
// Stage 2 event templates. Payloads come from the database functions that
// enqueue them; only titles and identifiers are used — never file contents.
// ---------------------------------------------------------------------------
type Payload = Record<string, unknown>;
const str = (v: unknown, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0));

function actionEmail(subject: string, title: string, lines: string[], cta: { label: string; href: string }): RenderedEmail {
  const clean = lines.filter(Boolean);
  return { subject, text: `${clean.join('\n\n')}\n\n${cta.label}: ${cta.href}\n`, html: layout(title, clean, cta) };
}

const nzDateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} (NZ time)`;
};
/** A calendar date (YYYY-MM-DD) as written, e.g. "1 Dec 2026". Formatted in UTC so it never shifts a day. */
const nzDate = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-NZ', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
};

const METHOD: Record<string, string> = { written: 'Written brief', moodboard: 'Visual mood board', both: 'Written brief + mood board' };

export function renderEventEmail(template: string, p: Payload, appUrl: string): RenderedEmail | null {
  const request = `${appUrl}/requests/${str(p.job_request_id)}`;
  const adminRequest = `${appUrl}/admin/requests/${str(p.job_request_id)}`;
  const project = `${appUrl}/projects/${str(p.project_id)}`;
  const adminProject = `${appUrl}/admin/projects/${str(p.project_id)}`;
  const title = str(p.title, str(p.project_title, 'your project'));
  switch (template) {
    case 'admin_new_job_request': {
      const items = num(p.moodboard_items);
      return actionEmail(`New job request: ${title} — ${str(p.organisation_name, 'client')}`, 'New job request', [
        `${str(p.organisation_name, 'A client')} has submitted a new job request: “${title}”.`,
        `Category: ${str(p.category, 'not set')} · Brief: ${METHOD[str(p.briefing_method)] ?? 'Written brief'}` +
          (items ? ` · Mood board: ${items} inspiration item${items === 1 ? '' : 's'}` : '') +
          ` · Attachments: ${num(p.attachments)}`,
        p.preferred_deadline ? `Preferred completion date: ${str(p.preferred_deadline)} (not yet agreed).` : '',
        'Review the request to accept it, ask for more information or decline it.',
      ], { label: 'Review the request', href: adminRequest });
    }
    case 'admin_request_reply':
      return actionEmail(`Reply received: ${title}`, 'The client has replied', [
        `There is a new reply on the job request “${title}”.`,
      ], { label: 'Read the reply', href: adminRequest });
    case 'client_request_info':
      return actionEmail(`Red Cherry has a question about “${title}”`, 'We need a little more information', [
        `Thanks for your job request “${title}”. Before we can go further we need a little more information from you.`,
        'Please sign in to read our question and reply.',
      ], { label: 'Read and reply', href: request });
    case 'client_request_accepted':
      return actionEmail(`Your request has been accepted: ${title}`, 'Your request has been accepted', [
        `Good news — Red Cherry has accepted your job request “${title}” and set it up as a project${p.project_reference ? ` (${str(p.project_reference)})` : ''}.`,
        'You can follow progress, share files and message the team from the project page.',
      ], { label: 'Open the project', href: project });
    case 'client_request_declined':
      return actionEmail(`Update on your request: ${title}`, 'Update on your request', [
        `Thank you for your job request “${title}”. Unfortunately Red Cherry is not able to take it on.`,
        str(p.note) ? `Note from Red Cherry: ${str(p.note)}` : 'If you would like to talk about it, please get in touch.',
      ], { label: 'View the request', href: request });
    case 'client_project_created':
      return actionEmail(`New project: ${title}`, 'A new project has been set up', [
        `Red Cherry has set up a new project for your organisation: “${title}”${p.project_reference ? ` (${str(p.project_reference)})` : ''}.`,
      ], { label: 'Open the project', href: project });
    case 'client_documents_available':
      return actionEmail(`New file available: ${title}`, 'A new file is ready for you', [
        `Red Cherry has shared “${str(p.filename, 'a file')}” on the project “${title}”.`,
        'For your security, files are not attached to emails. Sign in to download it.',
      ], { label: 'View project files', href: `${project}#files` });
    case 'admin_client_upload':
      return actionEmail(`Client upload: ${str(p.filename, 'file')} — ${title}`, 'A client uploaded a file', [
        `“${str(p.filename, 'A file')}” was uploaded to “${title}” and has passed the virus scan.`,
      ], { label: 'View project files', href: `${adminProject}#files` });
    case 'admin_upload_rejected':
      return actionEmail(`Upload rejected: ${str(p.filename, 'file')} — ${title}`, 'An upload was rejected', [
        `“${str(p.filename, 'A file')}”${p.project_title ? ` on “${str(p.project_title)}”` : ''} was rejected: ${str(p.reason, 'it failed the security check')}.`,
        'The file has been deleted and cannot be downloaded.',
      ], { label: 'Open Red Cherry Client Studio', href: `${appUrl}/admin` });
    case 'admin_client_message':
      return actionEmail(`New message: ${title}`, 'New project message', [
        `A client has posted a new message on “${title}”.`,
      ], { label: 'Read the message', href: `${adminProject}#discussion` });
    case 'admin_moodboard_changed':
      return actionEmail(`Inspiration updated: ${title}`, 'The client has updated their mood board', [
        `The visual inspiration for “${title}” has changed.`,
        str(p.summary) ? `Client's note: ${str(p.summary)}` : '',
        'Changed and new items are highlighted on the board. This does not change any status or approval.',
      ], { label: 'View the mood board', href: p.project_id ? `${adminProject}#moodboard` : `${adminRequest}#moodboard` });
    case 'client_review_reminder':
    case 'client_approval_reminder': {
      const website = p.proof_type === 'website_preview';
      const pkg = str(p.package_title, website ? 'Website' : 'Artwork');
      const approve = template === 'client_approval_reminder';
      const late = num(p.days_overdue);
      const when = p.requested_review_date ? `Red Cherry asked for ${approve ? 'a decision' : 'feedback'} by ${nzDate(str(p.requested_review_date))}` : '';
      return actionEmail(
        `Reminder: ${pkg} v${num(p.version_number)} is waiting for your ${approve ? 'approval or changes' : 'feedback'} (${title})`,
        approve ? 'Waiting for your approval' : 'Waiting for your feedback', [
          `Version ${num(p.version_number)} of “${pkg}” for the project “${title}” is still waiting${late > 0 ? ` (${late} day${late === 1 ? '' : 's'} past the requested date)` : ''}.`,
          when ? `${when}.` : '',
          approve
            ? 'You are a designated approver, so you can approve it or ask for changes in the portal.'
            : 'You can leave comments or ask for changes in the portal. A designated approver at your organisation gives the final approval.',
          'If you have already replied, or someone else is handling it, you can ignore this email.',
        ], { label: approve ? 'Review and approve' : 'Review the proof', href: `${project}/proofs/${str(p.proof_package_id)}` });
    }
    case 'client_proof_ready':
    case 'client_proof_revised': {
      const website = p.proof_type === 'website_preview';
      const pkg = str(p.package_title, website ? 'Website' : 'Artwork');
      const revised = template === 'client_proof_revised';
      const subject = revised
        ? `Your revised ${website ? 'website preview' : 'artwork'} is ready — ${pkg} v${num(p.version_number)} (${title})`
        : `Your Red Cherry ${website ? 'website preview' : 'artwork'} is ready for review — ${pkg} (${title})`;
      return actionEmail(subject, revised ? `Version ${num(p.version_number)} is ready for review` : `Your ${website ? 'website preview' : 'artwork'} is ready for review`, [
        revised
          ? `Red Cherry has published version ${num(p.version_number)} of “${pkg}” for the project “${title}”.`
          : `Red Cherry has published “${pkg}” (version ${num(p.version_number)}) for the project “${title}”.`,
        str(p.message) ? `Message from Red Cherry: ${str(p.message)}` : '',
        p.requested_review_date ? `We'd appreciate your feedback by ${nzDate(str(p.requested_review_date))}.` : '',
        website
          ? 'Sign in to open the preview, leave page-by-page feedback or approve it.'
          : 'For your security the artwork is not attached to this email. Sign in to view it, leave feedback or approve it.',
      ], { label: website ? 'Review the website' : 'Review artwork', href: p.proof_package_id ? `${project}/proofs/${str(p.proof_package_id)}` : `${project}#proofs` });
    }
    case 'admin_changes_requested':
    case 'admin_feedback_comment': {
      const pkg = str(p.package_title, 'a proof');
      const changes = template === 'admin_changes_requested';
      const items = num(p.items);
      const files = num(p.files);
      const annotated = num(p.annotated_files);
      return actionEmail(
        p.amendment ? `Feedback updated — ${title}: ${pkg}` : changes ? `Changes requested — ${title}: ${pkg} v${num(p.version_number)}` : `New comment — ${title}: ${pkg} v${num(p.version_number)}`,
        p.amendment ? 'The client added to their feedback' : changes ? 'The client has requested changes' : 'The client left a comment',
        [
          p.amendment
            ? `A client added a clarification to their feedback on “${pkg}” (project “${title}”).`
            : `${str(p.author_name, 'A client')}${p.organisation_name ? ` (${str(p.organisation_name)})` : ''} ${changes ? 'requested changes to' : 'commented on'} “${pkg}” version ${num(p.version_number)} on the project “${title}”.`,
          p.amendment ? '' : `Annotated files attached: ${annotated ? `yes (${annotated})` : 'no'}${files - annotated > 0 ? ` · other attachments: ${files - annotated}` : ''}${items ? ` · page items: ${items}` : ''}`,
        ],
        { label: 'Read the feedback', href: p.proof_package_id ? `${adminProject}/proofs/${str(p.proof_package_id)}#feedback` : `${adminProject}#proofs` },
      );
    }
    case 'admin_artwork_approved':
    case 'admin_internal_approval': {
      const pkg = str(p.package_title, 'Artwork');
      const internal = template === 'admin_internal_approval';
      const kind = p.proof_type === 'website_preview' ? 'Website' : 'Artwork';
      return actionEmail(
        internal ? `Red Cherry internal approval — ${title}: ${pkg} v${num(p.version_number)}` : `${kind} approved — ${title}: ${pkg} v${num(p.version_number)}`,
        internal ? 'Red Cherry internal approval recorded' : `${kind} approved by the client`,
        [
          `Client: ${str(p.organisation_name, '—')} · Proof: “${pkg}” · Approved version: ${num(p.version_number)}`,
          `Approved by: ${str(p.approver_name, '—')} · Approval type: ${internal ? 'Red Cherry Internal Approval' : 'Client Approval'} · ${p.approved_at ? nzDateTime(str(p.approved_at)) : ''}`,
          internal && p.completes === false ? 'Client sign-off is still required for this proof.' : '',
        ],
        { label: 'View the approval record', href: p.proof_package_id ? `${adminProject}/proofs/${str(p.proof_package_id)}#approvals` : adminProject },
      );
    }
    case 'client_approval_confirmed': {
      const pkg = str(p.package_title, 'Your proof');
      const website = p.proof_type === 'website_preview';
      const type = p.recorded ? 'Client approval (received outside the portal, recorded by Red Cherry)' : p.internal ? 'Red Cherry Internal Approval' : 'Client Approval';
      return actionEmail(`${website ? 'Website' : 'Artwork'} approval confirmed — ${pkg} (${title})`, `${website ? 'Website' : 'Artwork'} approval confirmed`, [
        `Project: ${title} · Proof: “${pkg}” · Approved version: ${num(p.version_number)}`,
        `Approval type: ${type}${p.approved_at ? ` · ${nzDateTime(str(p.approved_at))}` : ''}`,
        'The approval record — who approved, when, and the exact files — is kept in the portal.',
      ], { label: 'View the approval', href: p.proof_package_id ? `${project}/proofs/${str(p.proof_package_id)}` : project });
    }
    case 'client_final_files_ready': {
      const n = num(p.files);
      return actionEmail(`Final files ready: ${str(p.package_title, 'your artwork')} — ${title}`, 'Your final files are ready', [
        `Red Cherry has sent ${n} final file${n === 1 ? '' : 's'} for “${str(p.package_title, 'your artwork')}” on the project “${title}”.`,
        'For your security, files are not attached to emails. Sign in to download them.',
      ], { label: 'Download the final files', href: p.proof_package_id ? `${project}/proofs/${str(p.proof_package_id)}#final-files` : project });
    }
    case 'admin_brand_asset_pending':
      return actionEmail(`New Brand Hub asset to check: ${str(p.title, 'asset')} — ${str(p.organisation_name, 'client')}`, 'A client added to their Brand Hub', [
        `${str(p.organisation_name, 'A client')} added “${str(p.title, 'an asset')}” to their Brand Hub.`,
        'It is marked “awaiting Red Cherry check” until you approve it.',
      ], { label: 'Check the asset', href: p.organisation_id ? `${appUrl}/admin/organisations/${str(p.organisation_id)}/brand` : `${appUrl}/admin` });
    case 'client_concepts_ready': {
      const pkg = str(p.package_title, 'Design concepts');
      return actionEmail(`Design concepts ready for you — ${pkg} (${title})`, 'Your design concepts are ready', [
        `Red Cherry has prepared ${num(p.concepts) || 'several'} design concepts for “${pkg}” on the project “${title}”.`,
        str(p.message) ? `Message from Red Cherry: ${str(p.message)}` : '',
        'Sign in to compare them and tell us which creative direction you prefer. This is not final approval for production.',
      ], { label: 'Compare the concepts', href: p.proof_package_id ? `${project}/proofs/${str(p.proof_package_id)}` : `${project}#proofs` });
    }
    case 'admin_concept_response': {
      const pkg = str(p.package_title, 'design concepts');
      const final = p.kind === 'final';
      const none = p.none_suitable === true;
      const what = none ? 'none of the concepts are suitable' : str(p.preferred, 'a concept');
      return actionEmail(
        `${final ? (none ? 'No concept selected' : 'Direction selected') : 'Concept feedback'}${p.changed ? ' (changed)' : ''} — ${title}: ${pkg}`,
        final ? (none ? 'The client found none of the concepts suitable' : 'The client selected a creative direction') : 'New concept feedback',
        [
          `${str(p.author_name, 'A client')}${p.organisation_name ? ` (${str(p.organisation_name)})` : ''} ${final ? 'made the final selection' : 'shared a preference'} on “${pkg}” for the project “${title}”: ${what}.`,
          p.changed ? 'This replaces their earlier response; both are kept in the history.' : '',
          num(p.comments) ? `Comments included: ${num(p.comments)}` : '',
        ],
        { label: 'Read the response', href: p.proof_package_id ? `${adminProject}/proofs/${str(p.proof_package_id)}#responses` : adminProject },
      );
    }
    case 'admin_diagnostics_corrected': {
      const pkg = str(p.package_title, 'the website preview');
      return actionEmail(`Device details updated — ${title}: ${pkg}`, 'The client updated device details', [
        `${str(p.author_name, 'A client')} corrected the device and browser details on a feedback item for “${pkg}” on the project “${title}”.`,
        'The original details are kept alongside the correction.',
      ], { label: 'See the feedback', href: p.proof_package_id ? `${adminProject}/proofs/${str(p.proof_package_id)}#feedback` : adminProject });
    }
    case 'client_onboarding_assigned':
      return actionEmail(`Getting started with Red Cherry — ${str(p.checklist_name, 'a few set-up steps')}`, 'A few things to help us get started', [
        `Red Cherry has added a short getting-started checklist for ${str(p.organisation_name, 'your organisation')}${num(p.tasks) ? ` (${num(p.tasks)} items)` : ''}.`,
        'Things like your logo and who approves work help us get your first jobs right. Nothing on the list stops you sending job requests, and it is not a legal agreement.',
      ], { label: 'Open the checklist', href: `${appUrl}/onboarding` });
    case 'admin_storage_warning':
      return actionEmail(`Storage at ${num(p.threshold)}% of the allowance`, 'File storage is filling up', [
        `The portal is using ${num(p.percent)}% of its storage allowance and has passed the ${num(p.threshold)}% warning level.`,
        'This warning is sent once per level. The storage page shows which clients and projects use the most, and a read-only list of things that could be tidied up. Nothing is deleted automatically.',
      ], { label: 'Open storage', href: `${appUrl}/admin/storage` });
    case 'admin_onboarding_completed':
      return actionEmail(`Onboarding complete — ${str(p.organisation_name, 'a client')}`, 'A client finished their getting-started checklist', [
        `${str(p.organisation_name, 'A client')} has completed “${str(p.checklist_name, 'their checklist')}”.`,
        'Any notes they added are on the client page, and new uploads are in their Brand Hub awaiting your check.',
      ], { label: 'Open the client', href: p.organisation_id ? `${appUrl}/admin/organisations/${str(p.organisation_id)}#onboarding` : `${appUrl}/admin/organisations` });
    case 'client_website_launched':
      return actionEmail(`Your website is live: ${str(p.package_title, 'Website')} — ${title}`, 'Your website is live', [
        `“${str(p.package_title, 'Your website')}” for the project “${title}” has been launched.`,
        p.live_url ? `It is now live at ${str(p.live_url)}` : '',
      ], { label: 'Open the project', href: project });
    default:
      return null;
  }
}
