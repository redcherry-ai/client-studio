import 'server-only';
import { randomUUID } from 'node:crypto';
import { serverEnv } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateInvitationToken, hashInvitationToken } from '@/lib/invitations/token';
import { adminArtworkApprovedEmail, genericEmail, invitationEmail, renderEventEmail, type RenderedEmail } from './templates';
import { sendEmail } from './transport';

type OutboxRow = {
  id: string;
  template: string;
  recipient_email: string;
  payload: Record<string, unknown>;
  dedupe_key: string;
  project_id: string | null;
};

class PermanentFailure extends Error {}

/**
 * Processes due rows from the durable notification outbox. Safe to run
 * concurrently (rows are claimed with SKIP LOCKED) and safe to retry: the
 * underlying client action is already committed, and each row is sent at most
 * once per successful attempt (Resend also receives an idempotency key).
 */
export async function dispatchOutbox(limit = 20) {
  const admin = createAdminClient();
  const worker = `web-${randomUUID().slice(0, 8)}`;
  const { data, error } = await admin.rpc('claim_notifications', { p_worker: worker, p_limit: limit });
  if (error) throw error;
  const rows = (data ?? []) as OutboxRow[];
  const summary = { claimed: rows.length, sent: 0, failed: 0 };

  for (const row of rows) {
    try {
      const email = await render(row);
      const result = await sendEmail(row.recipient_email, email, row.dedupe_key);
      await admin.rpc('complete_notification', {
        p_id: row.id, p_success: true, p_provider: result.provider, p_provider_message_id: result.messageId ?? undefined,
      });
      summary.sent++;
    } catch (err) {
      summary.failed++;
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof PermanentFailure) {
        await admin.rpc('complete_notification', { p_id: row.id, p_success: false, p_provider: 'none', p_error: message });
        await admin.from('notification_outbox').update({ status: 'dead' }).eq('id', row.id);
      } else {
        await admin.rpc('complete_notification', { p_id: row.id, p_success: false, p_provider: serverEnv().EMAIL_TRANSPORT, p_error: message });
      }
    }
  }
  return summary;
}

async function render(row: OutboxRow): Promise<RenderedEmail> {
  const { APP_URL } = serverEnv();
  switch (row.template) {
    case 'invitation': {
      const invitationId = String(row.payload.invitation_id ?? '');
      // Mint a fresh token only now, at send time, so raw tokens are never stored.
      const token = generateInvitationToken();
      const { data, error } = await createAdminClient().rpc('mint_invitation_token', {
        p_invitation_id: invitationId, p_token_hash: hashInvitationToken(token),
      });
      if (error) throw error;
      const inv = data?.[0];
      if (!inv) throw new PermanentFailure('Invitation is no longer open (accepted, revoked or expired)');
      return invitationEmail({
        organisationName: inv.organisation_name, role: inv.role, expiresAt: inv.expires_at, link: `${APP_URL}/invite/${token}`,
      });
    }
    case 'admin_artwork_approved':
      return adminArtworkApprovedEmail({
        projectTitle: String(row.payload.project_title ?? 'Project'),
        projectReference: String(row.payload.project_reference ?? ''),
        versionNumber: Number(row.payload.version_number ?? 0),
        packageTitle: row.payload.package_title ? String(row.payload.package_title) : undefined,
        approverName: row.payload.approver_name ? String(row.payload.approver_name) : undefined,
        link: row.payload.proof_package_id && row.payload.project_id
          ? `${APP_URL}/admin/projects/${String(row.payload.project_id)}/proofs/${String(row.payload.proof_package_id)}#approvals`
          : `${APP_URL}/admin`,
      });
    default: {
      const event = renderEventEmail(row.template, row.payload, APP_URL);
      if (event) return event;
      return genericEmail({
        subject: 'Update from Red Cherry Client Studio',
        message: 'There is a new update waiting for you in Red Cherry Client Studio.',
        link: `${APP_URL}/dashboard`,
      });
    }
  }
}
