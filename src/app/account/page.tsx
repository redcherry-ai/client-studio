import type { Metadata } from 'next';
import { requireUser } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { ROLE_LABELS } from '@/lib/labels';
import { PortalFrame } from '@/components/portal-frame';
import { Badge, Card, CardTitle, PageHeader, buttonStyles } from '@/components/ui';
import { MfaEnrolment, PasswordForm, ProfileForm } from './forms';
import { removeMfaAction } from './actions';

export const metadata: Metadata = { title: 'Your account' };

export default async function AccountPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: profile }, { data: factors }] = await Promise.all([
    supabase.from('profiles').select('full_name, phone').eq('id', user.id).single(),
    supabase.auth.mfa.listFactors(),
  ]);
  const verified = factors?.totp ?? [];

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="Account" title="Your account" description={user.email} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle>Your details</CardTitle>
          <ProfileForm fullName={profile?.full_name ?? ''} phone={profile?.phone ?? ''} />
        </Card>
        <Card>
          <CardTitle>Access</CardTitle>
          {user.isAdmin && <p className="mb-3"><Badge tone="cherry">Red Cherry administrator</Badge></p>}
          {user.memberships.length === 0 && !user.isAdmin && <p className="text-sm text-ink-soft">You are not currently a member of any organisation.</p>}
          <ul className="space-y-2 text-sm">
            {user.memberships.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3">
                <span>{m.organisation.name}</span><Badge>{ROLE_LABELS[m.role]}</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-ink-faint">Roles and artwork approval authority are managed by Red Cherry.</p>
        </Card>
        <Card>
          <CardTitle>Change password</CardTitle>
          <PasswordForm />
        </Card>
        <Card>
          <CardTitle>Two-step verification</CardTitle>
          {verified.length > 0 ? (
            <div className="space-y-4">
              <p className="text-sm text-ink-soft">Two-step verification is <strong className="text-ok-700">on</strong>. You will be asked for a code from your authenticator app when you sign in.</p>
              {verified.map((f) => (
                <form key={f.id} action={removeMfaAction} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3 text-sm">
                  <span>{f.friendly_name ?? 'Authenticator app'}</span>
                  <input type="hidden" name="factorId" value={f.id} />
                  <button className={buttonStyles.danger}>Remove</button>
                </form>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-ink-soft">Add a second step to your sign-in using an authenticator app. Recommended for anyone who approves artwork.</p>
              <MfaEnrolment />
            </div>
          )}
        </Card>
      </div>
    </PortalFrame>
  );
}
