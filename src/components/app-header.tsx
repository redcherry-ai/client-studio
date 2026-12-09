import Link from 'next/link';
import type { CurrentUser } from '@/lib/auth/dal';
import { Logo } from './ui';

export function AppHeader({ user, nav }: { user: CurrentUser; nav: Array<{ href: string; label: string }> }) {
  const name = user.fullName ?? user.email;
  return (
    <header className="border-b border-line bg-surface/90 backdrop-blur">
      <div className={`mx-auto flex ${user.isAdmin ? "max-w-7xl" : "max-w-6xl"} flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6`}>
        <Link href={user.isAdmin ? '/admin' : '/dashboard'} aria-label="Red Cherry Client Studio home"><Logo compact /></Link>
        {nav.length > 0 && <nav aria-label="Main" className="order-3 flex w-full gap-0.5 overflow-x-auto text-sm lg:order-2 lg:w-auto">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-full px-2.5 py-1.5 text-ink-soft hover:bg-cherry-50 hover:text-cherry-800">
              {n.label}
            </Link>
          ))}
        </nav>}
        <div className="order-2 flex items-center gap-3 text-sm lg:order-3">
          {/* Always visible beside Sign out: "Account" on small screens, the person's name on wide ones. */}
          <Link href="/account" className="max-w-[10rem] truncate rounded-full px-2.5 py-1.5 text-ink-soft hover:bg-cherry-50 hover:text-cherry-800" title={`Your account (${user.email})`}>
            <span className={user.isAdmin ? '2xl:hidden' : 'sm:hidden'}>Account</span>
            <span className={`hidden ${user.isAdmin ? '2xl:inline' : 'sm:inline'}`}>{name}</span>
          </Link>
          <form action="/auth/signout" method="post">
            <button className="rounded-full border border-line px-3 py-1.5 text-ink-soft hover:border-cherry-200 hover:text-cherry-800">Sign out</button>
          </form>
        </div>
      </div>
    </header>
  );
}

export function AuthShell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle?: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center"><Logo /></div>
        <div className="rounded-3xl border border-line bg-surface p-7 shadow-[0_20px_50px_-30px_rgba(110,21,48,0.35)] sm:p-9">
          <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <div className="mt-2 text-sm text-ink-soft">{subtitle}</div>}
          <div className="mt-7">{children}</div>
        </div>
        <p className="mt-6 text-center text-xs text-ink-faint">
          Private portal for Red Cherry Marketing &amp; Design clients · <Link href="/privacy" className="underline hover:text-cherry-800">Privacy</Link>
        </p>
      </div>
    </main>
  );
}
