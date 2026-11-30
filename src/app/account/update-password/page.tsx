import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/app-header';
import { createClient } from '@/lib/supabase/server';
import { PasswordForm } from '../forms';

export const metadata: Metadata = { title: 'Choose a new password' };

export default async function UpdatePasswordPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/login?error=link');
  return (
    <AuthShell title="Choose a new password" subtitle="Use at least 12 characters, including letters and numbers.">
      <PasswordForm />
      <p className="mt-5 text-center text-sm"><Link href="/" className="text-cherry-700 hover:underline">Continue to the portal</Link></p>
    </AuthShell>
  );
}
