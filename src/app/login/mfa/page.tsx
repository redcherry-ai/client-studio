import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/app-header';
import { createClient } from '@/lib/supabase/server';
import { getAssurance, needsMfaStepUp } from '@/lib/auth/mfa';
import { safeNextPath } from '@/lib/validation';
import { MfaForm } from './mfa-form';

export const metadata: Metadata = { title: 'Two-step verification' };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/login');
  const { next } = await searchParams;
  if (!needsMfaStepUp(await getAssurance(supabase))) redirect(safeNextPath(next, '/'));
  return (
    <AuthShell title="Two-step verification" subtitle="Enter the 6-digit code from your authenticator app to continue.">
      <MfaForm next={next} />
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button className="text-sm text-ink-soft hover:text-cherry-800">Cancel and sign out</button>
      </form>
    </AuthShell>
  );
}
