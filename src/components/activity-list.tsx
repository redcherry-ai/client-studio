import { formatDateTime } from '@/lib/labels';
import { activityText, type LoadedProject } from '@/lib/projects';

export function ActivityList({ events, admin, limit = 20 }: { events: LoadedProject['activity']; admin: boolean; limit?: number }) {
  const rows = events.map((e) => ({ e, text: activityText(e.event_type, e.metadata) })).filter((r) => r.text).slice(0, limit);
  if (!rows.length) return <p className="text-sm text-ink-soft">No activity yet.</p>;
  return (
    <ol className="space-y-3 text-sm">
      {rows.map(({ e, text }) => {
        const actor = e.actor as { full_name: string | null; email: string; is_admin: boolean } | null;
        return (
          <li key={e.id} className="flex gap-3">
            <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cherry-200" />
            <span>
              <span>{text}</span>
              <span className="block text-xs text-ink-faint">
                {formatDateTime(e.created_at)}{actor ? ` · ${actor.is_admin ? 'Red Cherry' : (actor.full_name ?? actor.email)}` : ''}
                {admin && !e.client_visible && ' · internal'}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
