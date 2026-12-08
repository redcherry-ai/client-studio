import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader, buttonStyles, cn } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { ACTION_CATEGORIES, loadAdminActions, type ActionCategory } from '@/lib/action-centre';
import { formatDateTime } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { markAllSeenAction, markSeenAction } from './actions';

export const metadata: Metadata = { title: 'Action Centre' };

export default async function ActionCentre({ searchParams }: { searchParams: Promise<{ cat?: string; client?: string; only?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const supabase = await createClient();
  const all = await loadAdminActions(supabase, me.id);
  const cat = sp.cat && sp.cat in ACTION_CATEGORIES ? (sp.cat as ActionCategory) : null;
  const clients = [...new Map(all.filter((i) => i.clientId).map((i) => [i.clientId!, i.client!])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const scoped = all.filter((i) => !sp.client || i.clientId === sp.client);
  const shown = scoped.filter((i) => (!cat || i.category === cat) && (sp.only !== 'new' || i.isNew));
  const count = (c: ActionCategory) => scoped.filter((i) => i.category === c).length;
  const qs = (p: Record<string, string | null | undefined>) => {
    const u = new URLSearchParams();
    const merged = { cat: cat ?? undefined, client: sp.client, only: sp.only, ...p };
    for (const [k, v] of Object.entries(merged)) if (v) u.set(k, v);
    const s = u.toString();
    return s ? `/admin/actions?${s}` : '/admin/actions';
  };
  const newCount = scoped.filter((i) => i.isNew).length;

  return (
    <>
      <PageHeader eyebrow="Red Cherry" title="Action Centre"
        description="Everything waiting on Red Cherry, built from the live records. Items leave this list when the work is done — marking one as seen only removes the “New” highlight."
        actions={newCount > 0 ? <form action={markAllSeenAction}><button className={buttonStyles.secondary}>Mark all as seen</button></form> : undefined} />

      <div className="mb-4 flex flex-wrap gap-2" data-testid="action-filters">
        <Link href={qs({ cat: null })} className={cn('rounded-full border px-3 py-1 text-sm', !cat ? 'border-cherry-700 bg-cherry-700 text-white' : 'border-line bg-surface hover:border-cherry-200')}>
          All <span className="opacity-80">({scoped.length})</span></Link>
        {(Object.keys(ACTION_CATEGORIES) as ActionCategory[]).filter((c) => count(c) > 0).map((c) => (
          <Link key={c} href={qs({ cat: c })} data-testid={`filter-${c}`}
            className={cn('rounded-full border px-3 py-1 text-sm', cat === c ? 'border-cherry-700 bg-cherry-700 text-white' : 'border-line bg-surface hover:border-cherry-200')}>
            {ACTION_CATEGORIES[c]} <span className="opacity-80">({count(c)})</span></Link>
        ))}
      </div>
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 text-sm">
        {cat && <input type="hidden" name="cat" value={cat} />}
        <div><label htmlFor="client" className="mb-1 block text-xs font-medium">Client</label>
          <select id="client" name="client" defaultValue={sp.client ?? ''} className="rounded-xl border border-line bg-surface px-3 py-2">
            <option value="">All clients</option>{clients.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></div>
        <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="only" value="new" defaultChecked={sp.only === 'new'} />Only new ({newCount})</label>
        <button className={buttonStyles.secondary}>Apply</button>
      </form>

      <Card>
        {shown.length === 0 ? <EmptyState title={all.length === 0 ? 'Nothing is waiting on Red Cherry' : 'Nothing matches these filters'} /> : (
          <ul className="divide-y divide-line" data-testid="action-list">
            {shown.map((i) => (
              <li key={i.key} className="flex flex-wrap items-center gap-3 py-3" data-testid="action-item" data-key={i.key}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
                    <span>{ACTION_CATEGORIES[i.category]}</span>{i.client && <span>· {i.client}</span>}<span>· {formatDateTime(i.since)}</span>
                    {i.isNew && <Badge tone="cherry">New</Badge>}
                  </p>
                  <Link href={i.href} className={cn('block truncate hover:text-cherry-800', i.isNew ? 'font-semibold' : 'font-medium')}>{i.title}</Link>
                  <p className="text-sm text-ink-soft">{i.detail}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {i.isNew && <form action={markSeenAction}><input type="hidden" name="key" value={i.key} /><button className={cn(buttonStyles.ghost, 'text-xs')}>Mark seen</button></form>}
                  <Link href={i.href} className={cn(buttonStyles.secondary, 'text-xs')}>Open</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
