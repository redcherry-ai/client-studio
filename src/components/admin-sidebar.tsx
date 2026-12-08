'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from './ui';

export type NavSection = { heading: string; links: Array<{ href: string; label: string }> };

/** Administrator navigation: a sidebar on large screens, a collapsible menu on phones and tablets. */
export function AdminSidebar({ sections }: { sections: NavSection[] }) {
  const path = usePathname();
  const active = (href: string) => (href === '/admin' ? path === '/admin' : path === href || path.startsWith(`${href}/`));
  const list = (
    <nav aria-label="Administration" className="space-y-5 text-sm">
      {sections.map((s) => (
        <div key={s.heading}>
          <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{s.heading}</p>
          <ul className="space-y-0.5">
            {s.links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} aria-current={active(l.href) ? 'page' : undefined}
                  className={cn('block rounded-lg px-3 py-1.5', active(l.href) ? 'bg-cherry-50 font-medium text-cherry-800' : 'text-ink-soft hover:bg-cherry-50 hover:text-cherry-800')}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
  return (
    <>
      <details className="mb-6 rounded-xl border border-line bg-surface p-3 lg:hidden" data-testid="admin-menu">
        <summary className="cursor-pointer text-sm font-medium">Menu</summary>
        <div className="mt-3">{list}</div>
      </details>
      <aside className="hidden w-56 shrink-0 lg:block" data-testid="admin-sidebar">
        <div className="sticky top-6">{list}</div>
      </aside>
    </>
  );
}
