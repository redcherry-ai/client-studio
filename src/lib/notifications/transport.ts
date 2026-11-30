import 'server-only';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { serverEnv } from '@/lib/env';
import type { RenderedEmail } from './templates';

export type SendResult = { provider: string; messageId: string | null };

/**
 * Sends one email via the configured transport:
 *   smtp   — local development (Supabase's bundled Mailpit catches everything)
 *   resend — production (requires a verified sending domain)
 *   log    — records metadata only; nothing is sent
 * Never attach files.
 */
export async function sendEmail(to: string, email: RenderedEmail, idempotencyKey: string): Promise<SendResult> {
  const env = serverEnv();
  switch (env.EMAIL_TRANSPORT) {
    case 'smtp': {
      const transporter = nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: false });
      const info = await transporter.sendMail({ from: env.EMAIL_FROM, to, subject: email.subject, text: email.text, html: email.html });
      return { provider: 'smtp', messageId: info.messageId ?? null };
    }
    case 'resend': {
      const resend = new Resend(env.RESEND_API_KEY);
      const { data, error } = await resend.emails.send(
        { from: env.EMAIL_FROM, to, subject: email.subject, text: email.text, html: email.html },
        { idempotencyKey },
      );
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
      return { provider: 'resend', messageId: data?.id ?? null };
    }
    default:
      console.info(`[email:log] to=${to.replace(/(.).*@/, '$1***@')} subject="${email.subject}"`);
      return { provider: 'log', messageId: null };
  }
}
