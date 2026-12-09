import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChecklistFields } from '@/components/checklist';
import { Badge, Card, CardTitle, Notice, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { AddItemForm, ChecklistActions, ChecklistSettingsForm, ItemRow } from '../forms';

export const metadata: Metadata = { title: 'Approval checklist' };

export default async function ChecklistEditorPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: t }, { data: items }, { data: usedBy }] = await Promise.all([
    supabase.from('approval_checklist_templates').select('id, name, description, audience, status, updated_at, version:approval_checklist_versions!approval_checklist_current_fk(version_number, published_at)').eq('id', id).maybeSingle(),
    supabase.from('approval_checklist_items').select('id, label, notes, required, allow_na, na_reason_required').eq('template_id', id).order('sort_order').order('label'),
    supabase.from('approval_checklist_category_defaults').select('audience, category:project_categories(name)').eq('template_id', id),
  ]);
  if (!t) notFound();
  const list = items ?? [];
  const changed = t.status === 'published' && t.version ? new Date(t.updated_at) > new Date(t.version.published_at) : t.status === 'draft';
  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/checklists" className="text-ink-soft hover:text-cherry-800">← All checklists</Link></p>
      <PageHeader eyebrow={t.audience === 'client' ? 'Client approval checklist' : 'Red Cherry internal checklist'} title={t.name}
        description={<span className="inline-flex flex-wrap items-center gap-2">
          {t.status === 'published' ? <Badge tone="success">Published v{t.version?.version_number}</Badge> : <Badge tone="muted">{t.status === 'draft' ? 'Draft' : 'Archived'}</Badge>}
          {t.status === 'published' && changed && <Badge tone="attention">Unpublished changes</Badge>}
          {t.version && <span className="text-sm text-ink-soft">Last published {formatDateTime(t.version.published_at)}</span>}</span>}
        actions={<ChecklistActions id={t.id} status={t.status} changed={changed} />} />
      {t.status === 'published' && changed && <div className="mb-6"><Notice>Your edits are saved but not live yet. Publish to use them for proof versions published from now on. Versions already published keep their checklist.</Notice></div>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card>
            <CardTitle>Items</CardTitle>
            {list.length === 0 ? <p className="mb-4 text-sm text-ink-soft">No items yet.</p> : (
              <ol className="mb-4 space-y-2">{list.map((i, n) => <ItemRow key={i.id} id={t.id} item={i} first={n === 0} last={n === list.length - 1} />)}</ol>
            )}
            <h3 className="mb-2 text-sm font-semibold">Add an item</h3>
            <AddItemForm id={t.id} />
          </Card>
          {list.length > 0 && (
            <Card>
              <CardTitle>Preview <Badge tone="muted">As the approver sees it</Badge></CardTitle>
              <ChecklistFields name={t.name} items={list.map((i, n) => ({ ...i, key: `preview_${n}` }))} />
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <Card><CardTitle>Details</CardTitle><ChecklistSettingsForm id={t.id} name={t.name} description={t.description} /></Card>
          <Card>
            <CardTitle>Default for</CardTitle>
            {(usedBy ?? []).length === 0 ? <p className="text-sm text-ink-soft">No categories. Set defaults on the <Link href="/admin/checklists" className="underline">checklists page</Link>, or choose this checklist on a proof.</p>
              : <ul className="text-sm">{(usedBy ?? []).map((u, n) => <li key={n}>{u.category?.name}</li>)}</ul>}
          </Card>
        </div>
      </div>
    </>
  );
}
