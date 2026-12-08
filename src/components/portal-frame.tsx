import Link from 'next/link';
import type { CurrentUser } from '@/lib/auth/dal';
import { AdminSidebar, type NavSection } from './admin-sidebar';
import { AppHeader } from './app-header';

/** Red Cherry's administrator menu, grouped into sections (enhancement E4a). */
export const ADMIN_NAV: NavSection[] = [
  { heading: 'Today', links: [{ href: '/admin/actions', label: 'Action Centre' }, { href: '/admin', label: 'Dashboard' }] },
  { heading: 'Clients', links: [{ href: '/admin/organisations', label: 'Clients' }] },
  { heading: 'Work', links: [{ href: '/admin/requests', label: 'Job requests' }, { href: '/admin/projects', label: 'Projects' }] },
  { heading: 'Reviews', links: [{ href: '/admin/proofs', label: 'Proofs' }, { href: '/admin/feedback', label: 'Feedback' }] },
  { heading: 'Set-up', links: [{ href: '/admin/templates', label: 'Briefing templates' }, { href: '/admin/checklists', label: 'Approval checklists' }, { href: '/admin/onboarding', label: 'Onboarding checklists' }] },
  { heading: 'System', links: [{ href: '/admin/notifications', label: 'Emails' }, { href: '/admin/activity', label: 'Audit log' }, { href: '/admin/storage', label: 'Storage' }] },
];

const CLIENT_NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/projects', label: 'Projects' },
  { href: '/requests', label: 'Requests' },
  { href: '/brand', label: 'Brand Hub' },
  { href: '/account', label: 'Account' },
];

export function PortalFrame({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  return (
    <>
      <AppHeader user={user} nav={user.isAdmin ? [] : CLIENT_NAV} />
      {user.isAdmin ? (
        <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:flex-row lg:py-10">
          <AdminSidebar sections={ADMIN_NAV} />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      ) : (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6">{children}</main>
      )}
      <footer className="border-t border-line py-6 text-center text-xs text-ink-faint">
        Red Cherry Marketing &amp; Design · <Link className="hover:text-cherry-800" href="/privacy">Privacy</Link>
      </footer>
    </>
  );
}
