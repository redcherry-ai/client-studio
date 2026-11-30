import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell } from '@/components/app-header';
import { ButtonLink, Notice } from '@/components/ui';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { looksLikeInvitationToken } from '@/lib/invitations/token';
import { ROLE_LABELS, formatDate } from '@/lib/labels';
import { AcceptExistingForm, NewAccountForm } from './forms';

export const metadata: Metadata = { title: 'Accept your invitation' };

const STATE_MESSAGES: Record<string, string> = {
  used: 'This invitation has already been accepted. You can sign in with your email and password.',
  expired: 'This invitation has expired. Please ask Red Cherry to send you a new one.',
  revoked: 'This invitation is no longer valid. Please contact Red Cherry if you think this is a mistake.',
  invalid: 'This invitation link is not valid. It may have been replaced by a newer invitation email.',
};

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = looksLikeInvitationToken(token)
    ? (await createAdminClient().rpc('get_invitation_by_token', { p_token: token })).data?.[0]
    : undefined;

  if (!inv || inv.state !== 'open') {
    return (
      <AuthShell title="Invitation unavailable">
        <div className="space-y-5">
          <Notice tone="error">{STATE_MESSAGES[inv?.state ?? 'invalid']}</Notice>
          <ButtonLink href="/login" variant="secondary" className="w-full">Go to sign in</ButtonLink>
        </div>
      </AuthShell>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const signedInEmail = (data?.claims?.email as string | undefined)?.toLowerCase();
  const matches = signedInEmail === inv.email.toLowerCase();

  const subtitle = (
    <>You have been invited to join <strong className="text-ink">{inv.organisation_name}</strong> as a{' '}
      {ROLE_LABELS[inv.role]}. This invitation expires on {formatDate(inv.expires_at)}.</>
  );

  if (signedInEmail && !matches) {
    return (
      <AuthShell title="Accept your invitation" subtitle={subtitle}>
        <div className="space-y-4">
          <Notice tone="error">You are signed in as {signedInEmail}, but this invitation is for {inv.email}. Sign out, then open the invitation link again.</Notice>
          <form action="/auth/signout" method="post"><button className="w-full rounded-full border border-line py-2.5 text-sm">Sign out</button></form>
        </div>
      </AuthShell>
    );
  }

  if (inv.account_exists) {
    return (
      <AuthShell title="Accept your invitation" subtitle={subtitle}>
        {matches ? (
          <AcceptExistingForm token={token} />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-ink-soft">You already have a Red Cherry Client Studio account for {inv.email}. Sign in to accept.</p>
            <ButtonLink href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="w-full">Sign in to accept</ButtonLink>
          </div>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome to Red Cherry Client Studio" subtitle={subtitle}>
      <NewAccountForm token={token} email={inv.email} />
      <p className="mt-5 text-center text-xs text-ink-faint">
        By accepting you agree to how we handle your information, as described in our <Link href="/privacy" className="underline">privacy notice</Link>.
      </p>
    </AuthShell>
  );
}
