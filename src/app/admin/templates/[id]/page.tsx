import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BriefQuestions } from '@/components/brief-questions';
import { Badge, Card, CardTitle, Notice, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { AddFieldForm, FieldRowEditor, TemplateActions, TemplateCategoriesForm, TemplateSettingsForm } from '../forms';

export const metadata: Metadata = { title: 'Briefing template' };

export default async function TemplateEditorPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [{ data: t }, { data: fields }, { data: categories }, { data: links }] = await Promise.all([
    supabase.from('brief_templates').select('id, name, description, status, is_fallback, updated_at, version:brief_template_versions!brief_templates_current_fk(version_number, published_at)').eq('id', id).maybeSingle(),
    supabase.from('brief_template_fields').select('id, key, type, label, help_text, required, visual_optional, options, sort_order').eq('template_id', id).order('sort_order').order('key'),
    supabase.from('project_categories').select('id, name').order('sort_order'),
    supabase.from('brief_template_categories').select('category_id').eq('template_id', id),
  ]);
  if (!t) notFound();
  const list = (fields ?? []).map((f) => ({ ...f, options: (f.options ?? []) as string[] }));
  const changed = t.status === 'published' && t.version ? new Date(t.updated_at) > new Date(t.version.published_at) : t.status === 'draft';

  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/templates" className="text-ink-soft hover:text-cherry-800">← All templates</Link></p>
      <PageHeader eyebrow="Briefing template" title={t.name}
        description={<span className="inline-flex flex-wrap items-center gap-2">
          {t.status === 'published' ? <Badge tone="success">Published v{t.version?.version_number}</Badge> : <Badge tone="muted">{t.status === 'draft' ? 'Draft' : 'Archived'}</Badge>}
          {t.status === 'published' && changed && <Badge tone="attention">Unpublished changes</Badge>}
          {t.version && <span className="text-sm text-ink-soft">Last published {formatDateTime(t.version.published_at)}</span>}</span>}
        actions={<TemplateActions id={t.id} status={t.status} isFallback={t.is_fallback} changed={changed} />} />
      {t.status === 'published' && changed && <div className="mb-6"><Notice>Your edits are saved but not live yet. Publish to use them for new requests. Requests already started keep the version they began with.</Notice></div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card>
            <CardTitle>Questions</CardTitle>
            {list.length === 0 ? <p className="mb-4 text-sm text-ink-soft">No questions yet.</p> : (
              <ol className="mb-4 space-y-2">{list.map((f, i) => <FieldRowEditor key={f.id} templateId={t.id} f={f} first={i === 0} last={i === list.length - 1} />)}</ol>
            )}
            <h3 className="mb-2 text-sm font-semibold">Add a question</h3>
            <AddFieldForm templateId={t.id} />
          </Card>
          <Card>
            <CardTitle>Preview <Badge tone="muted">As the client sees it</Badge></CardTitle>
            <BriefQuestions fields={list} initial={{}} method="written" />
          </Card>
        </div>
        <div className="space-y-6">
          <Card><CardTitle>Details</CardTitle><TemplateSettingsForm id={t.id} name={t.name} description={t.description} /></Card>
          <Card>
            <CardTitle>Used for</CardTitle>
            {t.is_fallback
              ? <p className="text-sm text-ink-soft">This is the General template: it is used for every category that has no template of its own.</p>
              : <TemplateCategoriesForm id={t.id} categories={categories ?? []} selected={(links ?? []).map((l) => l.category_id)} />}
            <p className="mt-3 text-xs text-ink-faint">If a category has more than one published template, the client chooses which fits their job.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
