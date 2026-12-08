import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, CardTitle, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { CHECKLIST_DISCLAIMER } from '@/lib/checklists';
import { formatDate } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { CategoryDefaultsForm, NewChecklistForm } from './forms';

export const metadata: Metadata = { title: 'Approval checklists' };

export default async function ChecklistsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data }, { data: categories }, { data: defaults }] = await Promise.all([
    supabase.from('approval_checklist_templates')
      .select('id, name, audience, status, updated_at, version:approval_checklist_versions!approval_checklist_current_fk(version_number, published_at), items:approval_checklist_items(id)')
      .order('status').order('name'),
    supabase.from('project_categories').select('id, name').order('sort_order'),
    supabase.from('approval_checklist_category_defaults').select('category_id, audience, template_id'),
  ]);
  const published = (data ?? []).filter((t) => t.status === 'published').map((t) => ({ id: t.id, name: t.name, audience: t.audience }));
  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/proofs" className="text-ink-soft hover:text-cherry-800">← Proofs</Link></p>
      <PageHeader eyebrow="Administration" title="Approval checklists"
        description="What an approver confirms before approving a proof. Each published version of a proof keeps the checklist it was published with." />
      <Card className="mb-6"><CardTitle>New checklist</CardTitle><NewChecklistForm /></Card>
      <Card className="mb-6">
        <ul className="divide-y divide-line">
          {(data ?? []).map((t) => {
            const changed = t.status === 'published' && t.version && new Date(t.updated_at) > new Date(t.version.published_at);
            return (
              <li key={t.id} data-testid="checklist-template-row">
                <Link href={`/admin/checklists/${t.id}`} className="flex flex-wrap items-center gap-3 px-2 py-3 hover:bg-cherry-50/40">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t.name}</span>
                    <span className="block text-xs text-ink-faint">{t.audience === 'client' ? 'Client approver' : 'Red Cherry (internal)'} · {(t.items ?? []).length} items
                      {t.version ? ` · v${t.version.version_number} published ${formatDate(t.version.published_at)}` : ''}</span>
                  </span>
                  <span className="flex gap-1.5">
                    {t.status === 'published' ? <Badge tone="success">Published</Badge> : <Badge tone="muted">{t.status === 'draft' ? 'Draft' : 'Archived'}</Badge>}
                    {changed && <Badge tone="attention">Unpublished changes</Badge>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
      <Card>
        <CardTitle>Defaults by category</CardTitle>
        <p className="mb-3 text-sm text-ink-soft">Used for a proof unless you choose a different checklist on the proof itself.</p>
        <CategoryDefaultsForm categories={categories ?? []} options={published} current={defaults ?? []} />
      </Card>
      <p className="mt-6 text-xs text-ink-faint">{CHECKLIST_DISCLAIMER}</p>
    </>
  );
}
