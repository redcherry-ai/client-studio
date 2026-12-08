import { Badge } from './ui';
import { DEVICE_LABELS, SOURCE_LABELS, type Source } from '@/lib/diagnostics';
import { formatDateTime } from '@/lib/labels';
import type { Diagnostics } from '@/lib/proofs';

const SourceTag = ({ s }: { s?: Source }) => s ? <span className="ml-1 text-[11px] text-ink-faint">({SOURCE_LABELS[s].toLowerCase()})</span> : null;

/** The current details for a feedback item, each value with its source, plus earlier versions if corrected. */
export function DiagnosticsView({ list }: { list: Diagnostics[] }) {
  if (list.length === 0) return null;
  const [d, ...earlier] = list;
  const rows: Array<[string, string | null, Source | undefined]> = [
    ['Device', d.device_type ? DEVICE_LABELS[d.device_type] : null, d.sources.device_type],
    ['Browser', d.browser, d.sources.browser],
    ['Operating system', d.os, d.sources.os],
    ['Window size', d.viewport_width ? `${d.viewport_width} × ${d.viewport_height} px` : null, d.sources.viewport],
  ];
  return (
    <div className="mt-2 rounded-lg border border-line bg-surface p-2.5 text-xs" data-testid="diagnostics">
      <p className="mb-1 flex flex-wrap items-center gap-2 font-semibold text-ink-soft">Device and browser
        {d.same_device === true && <Badge tone="muted">Seen on the device used to send this</Badge>}
        {d.same_device === false && <Badge tone="muted">Seen on a different device</Badge>}
        {d.supersedes_id && <Badge tone="muted">Corrected {formatDateTime(d.created_at)}</Badge>}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.filter(([, v]) => v).map(([k, v, s]) => <div key={k} className="contents"><dt className="text-ink-faint">{k}</dt><dd>{v}<SourceTag s={s} /></dd></div>)}
      </dl>
      {d.steps && <p className="mt-1 whitespace-pre-wrap"><span className="text-ink-faint">Steps to reproduce: </span>{d.steps}</p>}
      {earlier.length > 0 && (
        <details className="mt-1 text-ink-faint"><summary className="cursor-pointer">Earlier details ({earlier.length})</summary>
          <ul className="mt-1 space-y-0.5">{earlier.map((e) => (
            <li key={e.id}>{formatDateTime(e.created_at)}: {[e.device_type && DEVICE_LABELS[e.device_type], e.browser, e.os, e.viewport_width && `${e.viewport_width}×${e.viewport_height}`].filter(Boolean).join(' · ') || '—'}</li>
          ))}</ul>
        </details>
      )}
    </div>
  );
}
