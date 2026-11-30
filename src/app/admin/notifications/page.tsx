import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader, buttonStyles, cn } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { dispatchNowAction, retryNotificationAction } from '../actions';

export const metadata: Metadata = { title: 'Email delivery' };

const TONES = { pending: 'progress', processing: 'progress', sent: 'success', failed: 'attention', dead: 'cherry' } as const;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin();
  const { status } = await searchParams;
  const supabase = await createClient();
  let query = supabase.from('notification_outbox')
    .select('id, event_type, template, recipient_email, status, attempts, max_attempts, last_error, created_at, sent_at, next_attempt_at, notification_deliveries(count)')
    .order('created_at', { ascending: false }).limit(100);
  if (status === 'problem') query = query.in('status', ['failed', 'dead']);
  else if (status === 'pending') query = query.in('status', ['pending', 'processing']);
  const { data } = await query;

  const tab = (key: string | undefined, label: string) => (
    <Link href={key ? `/admin/notifications?status=${key}` : '/admin/notifications'}
      className={cn('rounded-full px-3 py-1.5 text-sm', status === key ? 'bg-cherry-700 text-white' : 'text-ink-soft hover:bg-cherry-50')}>{label}</Link>
  );

  return (
    <>
      <PageHeader eyebrow="Administration" title="Email delivery"
        description="Every notification is stored before it is sent. Failed emails are retried automatically with increasing delays; the client's action is never lost."
        actions={<form action={dispatchNowAction}><button className={buttonStyles.secondary}>Send queued emails now</button></form>} />
      <div className="mb-4 flex gap-2">{tab(undefined, 'All')}{tab('pending', 'Queued')}{tab('problem', 'Problems')}</div>
      <Card>
        {(data ?? []).length === 0 ? <EmptyState title="Nothing to show" /> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr><th className="px-2 py-2 font-medium">Event</th><th className="px-2 py-2 font-medium">Recipient</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Attempts</th><th className="px-2 py-2 font-medium">Created</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data!.map((n) => (
                  <tr key={n.id} className="align-top">
                    <td className="px-2 py-3"><p className="font-medium">{n.event_type}</p><p className="text-xs text-ink-faint">{n.template}</p></td>
                    <td className="px-2 py-3">{n.recipient_email}</td>
                    <td className="px-2 py-3"><Badge tone={TONES[n.status]}>{n.status}</Badge>
                      {n.last_error && <p className="mt-1 max-w-xs text-xs text-cherry-700">{n.last_error}</p>}
                      {n.status === 'failed' && <p className="mt-1 text-xs text-ink-faint">Next try {formatDateTime(n.next_attempt_at)}</p>}</td>
                    <td className="px-2 py-3">{n.attempts}/{n.max_attempts}</td>
                    <td className="px-2 py-3 text-ink-soft">{formatDateTime(n.created_at)}{n.sent_at && <p className="text-xs">Sent {formatDateTime(n.sent_at)}</p>}</td>
                    <td className="px-2 py-3 text-right">
                      {(n.status === 'failed' || n.status === 'dead') && (
                        <form action={retryNotificationAction}><input type="hidden" name="notificationId" value={n.id} /><button className={buttonStyles.ghost}>Retry now</button></form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
