import type { Metadata } from 'next';
import { AuthShell } from '@/components/app-header';
import { Notice } from '@/components/ui';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

const ERRORS: Record<string, string> = {
  link: 'That link is invalid or has expired. Please request a new one.',
  inactive: 'Your access to Red Cherry Client Studio is not currently active. Please contact Red Cherry.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; reset?: string }> }) {
  const { next, error, reset } = await searchParams;
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to review artwork, share files and keep your projects moving."
    >
      <div className="space-y-5">
        {error && ERRORS[error] && <Notice tone="error">{ERRORS[error]}</Notice>}
        {reset && <Notice tone="success">Your password has been updated. Please sign in.</Notice>}
        <LoginForm next={next} />
        <p className="border-t border-line pt-5 text-center text-xs text-ink-faint">
          Access is by invitation only. If you need an account, please contact your Red Cherry designer.
        </p>
      </div>
    </AuthShell>
  );
}
