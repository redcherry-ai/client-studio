import Link from 'next/link';
import type { CurrentUser } from '@/lib/auth/dal';
import { AppHeader } from './app-header';

export function PortalFrame({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const nav = user.isAdmin
    ? [
        { href: '/admin', label: 'Dashboard' },
        { href: '/admin/requests', label: 'Requests' },
        { href: '/admin/projects', label: 'Projects' },
        { href: '/admin/proofs', label: 'Proofs' },
        { href: '/admin/feedback', label: 'Feedback' },
        { href: '/admin/organisations', label: 'Clients' },
        { href: '/admin/notifications', label: 'Emails' },
        { href: '/admin/activity', label: 'Audit log' },
      ]
    : [
        { href: '/dashboard', label: 'Dashboard' },
        { href: '/projects', label: 'Projects' },
        { href: '/requests', label: 'Requests' },
        { href: '/brand', label: 'Brand Hub' },
        { href: '/account', label: 'Account' },
      ];
  return (
    <>
      <AppHeader user={user} nav={nav} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{children}</main>
      <footer className="border-t border-line py-6 text-center text-xs text-ink-faint">
        Red Cherry Marketing &amp; Design · <Link className="hover:text-cherry-800" href="/privacy">Privacy</Link>
      </footer>
    </>
  );
}
