import type { Metadata } from 'next';
import { Badge, Card, CardTitle, EmptyState, Notice, PageHeader, buttonStyles, cn } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { KIND_LABELS, ONBOARDING_NOTICE } from '@/lib/onboarding';
import { createClient } from '@/lib/supabase/server';
import { archiveTemplateAction, removeItemAction } from './actions';
import { AddItemForm, CreateTemplateForm } from './forms';

export const metadata: Metadata = { title: 'Onboarding checklists' };

export default async function OnboardingTemplatesPage() {
  await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from('onboarding_templates')
    .select('id, name, description, items:onboarding_template_items(id, sort_order, title, help_text, kind, required, brand_section)')
    .is('archived_at', null).order('created_at');
  const templates = data ?? [];
  return (
    <>
      <PageHeader eyebrow="Set-up" title="Onboarding checklists"
        description="Getting-started lists you can give a new client from their client page. Clients get their own copy, so editing a checklist here never changes one already given." />
      <div className="mb-6"><Notice>Shown to clients: “{ONBOARDING_NOTICE}”</Notice></div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {templates.length === 0 && <EmptyState title="No checklists yet" />}
          {templates.map((t) => (
            <Card key={t.id} data-testid="onboarding-template">
              <CardTitle action={<form action={archiveTemplateAction.bind(null, t.id)}><button className={cn(buttonStyles.ghost, 'text-xs')}>Archive</button></form>}>{t.name}</CardTitle>
              {t.description && <p className="mb-3 text-sm text-ink-soft">{t.description}</p>}
              <ol className="mb-4 space-y-2">
                {[...t.items].sort((a, b) => a.sort_order - b.sort_order).map((i) => (
                  <li key={i.id} className="flex items-start gap-3 rounded-lg bg-paper/60 p-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-medium">{i.title}<Badge tone="muted">{KIND_LABELS[i.kind as keyof typeof KIND_LABELS]}</Badge>{!i.required && <Badge tone="muted">Optional</Badge>}</p>
                      {i.help_text && <p className="text-xs text-ink-soft">{i.help_text}</p>}
                    </div>
                    <form action={removeItemAction.bind(null, i.id)}><button className={cn(buttonStyles.ghost, 'px-2 py-1 text-xs')}>Remove</button></form>
                  </li>
                ))}
              </ol>
              <AddItemForm templateId={t.id} />
            </Card>
          ))}
        </div>
        <Card><CardTitle>New checklist</CardTitle><CreateTemplateForm /></Card>
      </div>
    </>
  );
}
