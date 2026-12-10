import Link from 'next/link';
import { FileIcon } from './file-icon';
import { Badge, Card, CardTitle, EmptyState } from './ui';
import { AddAssetForm, AddColourForm, AddMessageForm, AddTypefaceForm, AssetActions, CopyValue, DeleteRowButton } from './brand-hub-client';
import { MESSAGE_KINDS, SECTIONS, currentVersion, type BrandAsset, type BrandHub, type loadBrandReferences } from '@/lib/brand';
import { formatBytes, formatDate } from '@/lib/labels';

const RASTER = /\.(jpe?g|png|webp)$/i;

function AssetCard({ a, profileId, canEdit, admin, maxMb }: { a: BrandAsset; profileId: string; canEdit: boolean; admin: boolean; maxMb: number }) {
  const v = currentVersion(a);
  const f = v?.file;
  const older = a.versions.filter((x) => x.id !== v?.id);
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3" data-testid="brand-asset">
      <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-paper">
        {f && f.status === 'available' && RASTER.test(f.original_filename)
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed preview URL; not optimisable
          ? <img src={`/api/files/${f.id}/preview`} alt={a.title} className="max-h-full max-w-full object-contain" loading="lazy" />
          : <FileIcon filename={f?.original_filename ?? ''} fileId={f?.id} />}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{a.title}</p>
        <p className="truncate text-xs text-ink-faint">
          {[a.variant, a.usage === 'both' ? 'Print & digital' : a.usage === 'print' ? 'Print' : a.usage === 'digital' ? 'Digital' : null, v ? `v${v.version_number}` : null, f ? formatBytes(f.size_bytes) : null].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {a.status === 'pending_verification' && <Badge tone="attention">Awaiting Red Cherry check</Badge>}
        {a.status === 'archived' && <Badge tone="muted">Archived</Badge>}
        {a.status === 'approved' && <Badge tone="success">Approved</Badge>}
        {f?.status === 'available' && <a href={`/api/files/${f.id}/download`} className="rounded-full px-2.5 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
        {v && (!f || f.status !== 'available') && <Badge tone="progress">Security check in progress</Badge>}
      </div>
      {older.length > 0 && (
        <details className="text-xs text-ink-soft"><summary className="cursor-pointer">Earlier versions ({older.length})</summary>
          <ul className="mt-1 space-y-1">{older.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-2">
              <span className="truncate">v{o.version_number} · {formatDate(o.created_at)}{o.note ? ` · ${o.note}` : ''}</span>
              {o.file?.status === 'available' && <a href={`/api/files/${o.file.id}/download`} className="text-cherry-700 hover:underline">Download</a>}
            </li>))}</ul>
        </details>
      )}
      {(canEdit || admin) && <AssetActions assetId={a.id} profileId={profileId} status={a.status} canEdit={canEdit} admin={admin} maxMb={maxMb} />}
    </li>
  );
}

export function BrandHubView({ hub, basePath, canEdit, admin, maxMb, showArchived }: {
  hub: BrandHub; basePath: string; canEdit: boolean; admin: boolean; maxMb: number; showArchived: boolean;
}) {
  const { profile, profiles, assets, colours, typography, messaging } = hub;
  if (!profile) return <EmptyState title="No Brand Hub yet">Red Cherry will set it up for you.</EmptyState>;
  const visible = assets.filter((a) => showArchived || a.status !== 'archived');
  const bySection = (k: string) => visible.filter((a) => a.section === k);
  const nav = [['#logos', 'Logos'], ['#colours', 'Colours'], ['#typography', 'Typography'], ['#guidelines', 'Guidelines'], ['#imagery', 'Imagery'], ['#voice', 'Voice & messaging'], ['#approved', 'Approved creative']];
  const archivedCount = assets.filter((a) => a.status === 'archived').length;

  const assetSection = (id: string, key: string, title: string, hint: string) => (
    <Card id={id} key={id}>
      <CardTitle>{title}</CardTitle>
      {hint && <p className="-mt-2 mb-4 text-sm text-ink-soft">{hint}</p>}
      {bySection(key).length === 0 ? <p className="mb-4 text-sm text-ink-soft">Nothing here yet.</p> : (
        <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {bySection(key).map((a) => <AssetCard key={a.id} a={a} profileId={profile.id} canEdit={canEdit} admin={admin} maxMb={maxMb} />)}
        </ul>
      )}
      {canEdit && <details><summary className="cursor-pointer text-sm font-medium text-cherry-700">Add to {title.toLowerCase()}</summary>
        <div className="mt-3"><AddAssetForm profileId={profile.id} maxMb={maxMb} defaultSection={key} admin={admin} /></div></details>}
    </Card>
  );
  const s = (k: string) => SECTIONS.find((x) => x.key === k)!;

  return (
    <div className="space-y-6">
      {profiles.length > 1 && (
        <nav aria-label="Brands" className="flex flex-wrap gap-2">
          {profiles.map((p) => (
            <Link key={p.id} href={`${basePath}?brand=${p.id}`} aria-current={p.id === profile.id ? 'page' : undefined}
              className={`rounded-full border px-3 py-1.5 text-sm ${p.id === profile.id ? 'border-cherry-600 bg-cherry-50 text-cherry-800' : 'border-line text-ink-soft hover:border-cherry-200'}`}>
              {p.name}{p.restricted ? ' · restricted' : ''}
            </Link>
          ))}
        </nav>
      )}
      <nav className="flex flex-wrap gap-1 text-sm" aria-label="Sections">
        {nav.map(([h, l]) => <a key={h} href={h} className="rounded-full px-3 py-1.5 text-ink-soft hover:bg-cherry-50 hover:text-cherry-800">{l}</a>)}
        {archivedCount > 0 && <Link href={`${basePath}?brand=${profile.id}${showArchived ? '' : '&archived=1'}`} className="rounded-full px-3 py-1.5 text-ink-faint hover:text-cherry-800">{showArchived ? 'Hide archived' : `Show archived (${archivedCount})`}</Link>}
      </nav>

      {assetSection('logos', 'logo', s('logo').label, s('logo').hint)}

      <Card id="colours">
        <CardTitle>Brand colours</CardTitle>
        {colours.length === 0 ? <p className="mb-4 text-sm text-ink-soft">No colours yet.</p> : (
          <ul className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {colours.map((c) => (
              <li key={c.id} className="flex gap-3 rounded-2xl border border-line bg-surface p-3" data-testid="brand-colour">
                <span className="h-16 w-16 shrink-0 rounded-xl border border-line" style={{ background: c.hex }} aria-hidden />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold">{c.name} <span className="font-normal text-ink-faint">· {c.role === 'primary' ? 'Primary' : 'Secondary'}</span></p>
                  <div className="flex flex-col items-start">
                    <CopyValue label="HEX" value={c.hex} />
                    {c.rgb && <CopyValue label="RGB" value={c.rgb} />}
                    {c.cmyk && <CopyValue label="CMYK" value={c.cmyk} />}
                    {c.pantone && <CopyValue label="Pantone" value={c.pantone} />}
                  </div>
                  {c.usage_notes && <p className="text-xs text-ink-soft">{c.usage_notes}</p>}
                  {canEdit && <DeleteRowButton table="brand_colours" id={c.id} label={c.name} />}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mb-4 text-xs text-ink-faint">Values are shown as supplied. Screen colours vary, and CMYK and Pantone references are not automatic conversions: check printed colour against a physical swatch.</p>
        {canEdit && <details><summary className="cursor-pointer text-sm font-medium text-cherry-700">Add a colour</summary><div className="mt-3"><AddColourForm profileId={profile.id} orgId={profile.organisation_id} /></div></details>}
      </Card>

      <Card id="typography">
        <CardTitle>Typography</CardTitle>
        {typography.length === 0 ? <p className="mb-4 text-sm text-ink-soft">No typefaces yet.</p> : (
          <ul className="mb-4 space-y-3">
            {typography.map((t) => (
              <li key={t.id} className="rounded-2xl border border-line bg-surface p-3 text-sm">
                <p className="font-semibold">{t.family} <span className="font-normal text-ink-faint">· {t.role === 'primary' ? 'Primary' : t.role === 'secondary' ? 'Secondary' : 'Other'}</span></p>
                {t.weights && <p className="text-ink-soft">{t.weights}</p>}
                {t.usage_notes && <p className="mt-1 whitespace-pre-wrap">{t.usage_notes}</p>}
                {t.source_url && <a href={t.source_url} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-cherry-700 hover:underline">Licensed source ↗</a>}
                {canEdit && <div><DeleteRowButton table="brand_typography" id={t.id} label={t.family} /></div>}
              </li>
            ))}
          </ul>
        )}
        {bySection('font').length > 0 && (
          <ul className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {bySection('font').map((a) => <AssetCard key={a.id} a={a} profileId={profile.id} canEdit={canEdit} admin={admin} maxMb={maxMb} />)}
          </ul>
        )}
        {canEdit && <details><summary className="cursor-pointer text-sm font-medium text-cherry-700">Add a typeface or font file</summary>
          <div className="mt-3 space-y-3"><AddTypefaceForm profileId={profile.id} orgId={profile.organisation_id} />
            <p className="text-xs text-ink-faint">Upload font files only if your licence allows you to share them.</p>
            <AddAssetForm profileId={profile.id} maxMb={maxMb} defaultSection="font" admin={admin} /></div></details>}
      </Card>

      {assetSection('guidelines', 'guideline', s('guideline').label, s('guideline').hint)}
      {assetSection('imagery', 'imagery', s('imagery').label, s('imagery').hint)}

      <Card id="voice">
        <CardTitle>Brand voice & messaging</CardTitle>
        {messaging.length === 0 ? <p className="mb-4 text-sm text-ink-soft">Nothing here yet.</p> : (
          <div className="mb-4 space-y-4">
            {Object.entries(MESSAGE_KINDS).filter(([k]) => messaging.some((m) => m.kind === k)).map(([k, label]) => (
              <section key={k}>
                <h3 className="mb-1 text-sm font-semibold text-ink-soft">{label}</h3>
                <ul className="space-y-2">{messaging.filter((m) => m.kind === k).map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-2 rounded-xl bg-paper/60 p-3 text-sm">
                    <span className="whitespace-pre-wrap">{m.body}</span>
                    {canEdit && <DeleteRowButton table="brand_messaging" id={m.id} label={label} />}
                  </li>))}</ul>
              </section>
            ))}
          </div>
        )}
        {canEdit && <details><summary className="cursor-pointer text-sm font-medium text-cherry-700">Add wording</summary><div className="mt-3"><AddMessageForm profileId={profile.id} orgId={profile.organisation_id} /></div></details>}
      </Card>

      {assetSection('approved', 'approved_creative', s('approved_creative').label, s('approved_creative').hint)}
      {bySection('other').length > 0 && assetSection('other', 'other', s('other').label, '')}
    </div>
  );
}

type Refs = Awaited<ReturnType<typeof loadBrandReferences>>;

/** Brand Hub assets attached to a request or project — the exact versions pinned at the time. */
export function BrandReferences({ refs, empty }: { refs: Refs; empty?: string }) {
  if (refs.length === 0) return empty ? <p className="text-sm text-ink-soft">{empty}</p> : null;
  return (
    <ul className="space-y-2" data-testid="brand-references">
      {refs.map((r) => {
        const v = r.version;
        const newer = v?.asset && v.asset.current_version_id !== v.id;
        return (
          <li key={r.id} className="flex items-center gap-3 text-sm">
            <FileIcon filename={v?.file?.original_filename ?? ''} fileId={v?.file?.id} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{v?.asset?.title ?? 'Brand asset'} <span className="font-normal text-ink-faint">· version {v?.version_number}</span></span>
              <span className="block truncate text-xs text-ink-faint">{v?.file?.original_filename}{newer ? ' · a newer version is in the Brand Hub' : ''}</span>
            </span>
            {v?.file?.status === 'available' && <a href={`/api/files/${v.file.id}/download`} className="rounded-full px-3 py-1 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>}
          </li>
        );
      })}
    </ul>
  );
}
