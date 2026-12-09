import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, CardTitle, EmptyState, Notice, PageHeader, cn } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatBytes, formatDateTime } from '@/lib/labels';
import { CLEANUP_REASONS, STORAGE_CATEGORY_LABELS, STORAGE_THRESHOLDS, loadStorage, percentUsed, warningLevel } from '@/lib/storage-usage';
import { createClient } from '@/lib/supabase/server';
import { AllowanceForm } from './forms';

export const metadata: Metadata = { title: 'Storage' };

function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-2 w-full overflow-hidden rounded-full bg-paper">
      <div className="h-full rounded-full bg-cherry-700" style={{ width: `${pct}%` }} />
    </div>
  );
}

export default async function StoragePage() {
  await requireAdmin();
  const supabase = await createClient();
  const { usage, cleanup } = await loadStorage(supabase);
  const pct = percentUsed(usage.total_bytes, usage.allowance_bytes);
  const level = warningLevel(pct);
  const biggestOrg = Math.max(1, ...usage.by_organisation.map((o) => o.bytes));
  const biggestCat = Math.max(1, ...usage.by_category.map((c) => c.bytes));

  return (
    <>
      <PageHeader eyebrow="System" title="Storage"
        description="How much of your file storage is in use, by client, project and type of file." />

      {level > 0 && (
        <div className="mb-6"><Notice tone="error">Storage is at {pct}% of the allowance (warning level {level}%). Consider tidying up or raising the plan&rsquo;s storage.</Notice></div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-6">
          <Card data-testid="storage-total">
            <CardTitle>In use</CardTitle>
            <p className="mb-2 text-2xl font-semibold"><span data-testid="storage-used">{formatBytes(usage.total_bytes)}</span> <span className="text-base font-normal text-ink-soft">of {formatBytes(usage.allowance_bytes)} · {pct}%</span></p>
            <Meter value={usage.total_bytes} max={usage.allowance_bytes} label="Storage used" />
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {STORAGE_THRESHOLDS.map((t) => (
                <Badge key={t} tone={usage.alerts.some((a) => a.threshold === t) ? 'cherry' : 'muted'}>{t}% warning{usage.alerts.some((a) => a.threshold === t) ? ' — sent' : ''}</Badge>
              ))}
            </div>
            <p className="mt-4 text-xs text-ink-soft" data-testid="storage-source">
              Source: the storage service&rsquo;s own record of stored files (actual stored size), measured {formatDateTime(usage.measured_at)}.
              {' '}{usage.object_count.toLocaleString('en-NZ')} stored files. Each stored file is counted once, even if it is used in several requests or versions.
              {' '}For comparison, the portal&rsquo;s file records add up to {formatBytes(usage.recorded_bytes)}; PDF page previews are not in those records.
            </p>
          </Card>

          <Card data-testid="storage-by-client">
            <CardTitle>By client</CardTitle>
            {usage.by_organisation.length === 0 ? <EmptyState title="Nothing stored yet" /> : (
              <ul className="space-y-3">
                {usage.by_organisation.map((o) => (
                  <li key={o.organisation_id ?? 'none'} className="text-sm">
                    <div className="mb-1 flex justify-between gap-3">
                      <span className="truncate">{o.organisation_id ? <Link className="hover:text-cherry-800" href={`/admin/organisations/${o.organisation_id}`}>{o.name}</Link> : 'Not linked to a client'}</span>
                      <span className="shrink-0 tabular-nums text-ink-soft">{formatBytes(o.bytes)} · {o.objects} {o.objects === 1 ? 'file' : 'files'}</span>
                    </div>
                    <Meter value={o.bytes} max={biggestOrg} label={`${o.name ?? 'Not linked'} storage`} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card data-testid="storage-by-category">
            <CardTitle>By type of file</CardTitle>
            <ul className="space-y-3">
              {usage.by_category.map((c) => (
                <li key={c.category} className="text-sm">
                  <div className="mb-1 flex justify-between gap-3">
                    <span>{STORAGE_CATEGORY_LABELS[c.category] ?? c.category}</span>
                    <span className="shrink-0 tabular-nums text-ink-soft">{formatBytes(c.bytes)} · {c.objects} {c.objects === 1 ? 'file' : 'files'}</span>
                  </div>
                  <Meter value={c.bytes} max={biggestCat} label={`${STORAGE_CATEGORY_LABELS[c.category] ?? c.category} storage`} />
                </li>
              ))}
            </ul>
          </Card>

          <Card data-testid="storage-by-project">
            <CardTitle>Largest projects</CardTitle>
            {usage.by_project.length === 0 ? <p className="text-sm text-ink-soft">No project files yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-ink-faint"><th className="py-1.5 font-medium">Project</th><th className="py-1.5 font-medium">Client</th><th className="py-1.5 text-right font-medium">Size</th></tr></thead>
                  <tbody>
                    {usage.by_project.map((p) => (
                      <tr key={p.project_id} className="border-t border-line">
                        <td className="py-1.5"><Link className="hover:text-cherry-800" href={`/admin/projects/${p.project_id}`}>{p.name}</Link></td>
                        <td className="py-1.5 text-ink-soft">{p.organisation}</td>
                        <td className="py-1.5 text-right tabular-nums">{formatBytes(p.bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card data-testid="storage-cleanup">
            <CardTitle>Possible clean-up</CardTitle>
            <p className="mb-3 text-sm text-ink-soft">
              A read-only list. Nothing is deleted automatically. Approval evidence, artwork versions, final files and Brand Hub files are never listed here.
            </p>
            {cleanup.length === 0 ? <p className="text-sm text-ink-soft">Nothing to tidy up.</p> : (
              <ul className="space-y-2">
                {cleanup.map((c) => (
                  <li key={`${c.bucket}/${c.object_path}`} data-testid="cleanup-candidate" className="rounded-lg bg-paper/60 p-2.5 text-sm">
                    <p className="flex flex-wrap items-center justify-between gap-2"><span className="break-all font-medium">{c.filename ?? c.object_path}</span><span className="tabular-nums text-ink-soft">{formatBytes(c.bytes)}</span></p>
                    <p className="text-xs text-ink-soft">{CLEANUP_REASONS[c.reason] ?? c.reason}{c.organisation_name ? ` · ${c.organisation_name}` : ''} · since {formatDateTime(c.since)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle>Allowance</CardTitle>
            <AllowanceForm gb={Math.round((usage.allowance_bytes / 1024 ** 3) * 100) / 100} />
          </Card>
          <Card>
            <CardTitle>Last 30 days</CardTitle>
            {usage.history.length === 0 ? <p className="text-sm text-ink-soft">The first daily snapshot is taken overnight.</p> : (
              <ul className="space-y-1 text-sm" data-testid="storage-history">
                {[...usage.history].reverse().map((h) => (
                  <li key={h.day} className={cn('flex justify-between tabular-nums')}><span className="text-ink-soft">{h.day}</span><span>{formatBytes(h.bytes)}</span></li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-ink-faint">Warnings at 70%, 85% and 95% are emailed to administrators once each, at the daily snapshot. A warning can be sent again only after usage drops back below that level.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
