import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, CardTitle, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDate } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { NewTemplateForm } from './forms';

export const metadata: Metadata = { title: 'Briefing templates' };

export default async function TemplatesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from('brief_templates')
    .select('id, name, description, status, is_fallback, updated_at, version:brief_template_versions!brief_templates_current_fk(version_number, published_at), categories:brief_template_categories(category:project_categories(name)), fields:brief_template_fields(id)')
    .order('status').order('name');
  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/requests" className="text-ink-soft hover:text-cherry-800">← Job requests</Link></p>
      <PageHeader eyebrow="Administration" title="Briefing templates"
        description="The questions clients answer when they request a type of work. Edit and publish them here; no code changes needed." />
      <Card className="mb-6"><CardTitle>New template</CardTitle><NewTemplateForm /></Card>
      <Card>
        <ul className="divide-y divide-line">
          {(data ?? []).map((t) => {
            const changed = t.status === 'published' && t.version && new Date(t.updated_at) > new Date(t.version.published_at);
            return (
              <li key={t.id} data-testid="template-row">
                <Link href={`/admin/templates/${t.id}`} className="flex flex-wrap items-center gap-3 px-2 py-3 hover:bg-cherry-50/40">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t.name}</span>
                    <span className="block text-xs text-ink-faint">
                      {t.is_fallback ? 'Used for every category without its own template' : (t.categories ?? []).map((c) => c.category?.name).filter(Boolean).join(', ') || 'No category yet'}
                      {' · '}{(t.fields ?? []).length} questions{t.version ? ` · v${t.version.version_number} published ${formatDate(t.version.published_at)}` : ''}
                    </span>
                  </span>
                  <span className="flex gap-1.5">
                    {t.status === 'published' && <Badge tone="success">Published</Badge>}
                    {t.status === 'draft' && <Badge tone="muted">Draft</Badge>}
                    {t.status === 'archived' && <Badge tone="muted">Archived</Badge>}
                    {changed && <Badge tone="attention">Unpublished changes</Badge>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
