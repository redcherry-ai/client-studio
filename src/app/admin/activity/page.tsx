import type { Metadata } from 'next';
import { Card, EmptyState, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Audit log' };

function summarise(metadata: unknown): string {
  const m = metadata as { changes?: Record<string, { from: unknown; to: unknown }> } | null;
  if (m?.changes) {
    return Object.entries(m.changes).map(([k, v]) => `${k}: ${JSON.stringify(v.from)} → ${JSON.stringify(v.to)}`).join('; ');
  }
  return '';
}

export default async function ActivityPage() {
  await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from('activity_events')
    .select('id, event_type, entity_type, entity_id, created_at, metadata, actor:profiles(email, full_name), organisation:organisations(name)')
    .order('created_at', { ascending: false }).limit(200);

  return (
    <>
      <PageHeader eyebrow="Administration" title="Audit log" description="An append-only record of account, permission, invitation and approval changes. Entries cannot be edited or deleted." />
      <Card>
        {(data ?? []).length === 0 ? <EmptyState title="No activity yet" /> : (
          <ul className="divide-y divide-line text-sm">
            {data!.map((e) => (
              <li key={e.id} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[180px_1fr]">
                <span className="text-xs text-ink-faint">{formatDateTime(e.created_at)}</span>
                <span>
                  <span className="font-medium">{e.event_type}</span>
                  {e.organisation && <span className="text-ink-soft"> · {e.organisation.name}</span>}
                  <span className="text-ink-soft"> · by {e.actor?.full_name ?? e.actor?.email ?? 'system'}</span>
                  {summarise(e.metadata) && <span className="mt-0.5 block break-all text-xs text-ink-faint">{summarise(e.metadata)}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
