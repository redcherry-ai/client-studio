import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingTasks } from '@/components/onboarding';
import { PortalFrame } from '@/components/portal-frame';
import { Card, CardTitle, EmptyState, Notice, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { ONBOARDING_NOTICE, loadOnboarding, progress } from '@/lib/onboarding';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Getting started' };

export default async function OnboardingPage() {
  const user = await requireUser();
  if (user.isAdmin) redirect('/admin/organisations');
  const supabase = await createClient();
  const orgs = user.memberships.map((m) => m.organisation);
  const lists = await Promise.all(orgs.map(async (o) => ({
    org: o,
    manager: user.memberships.some((m) => m.organisation.id === o.id && m.role === 'client_manager'),
    items: await loadOnboarding(supabase, o.id),
    profile: (await supabase.from('brand_profiles').select('id').eq('organisation_id', o.id).is('archived_at', null).order('is_default', { ascending: false }).limit(1).maybeSingle()).data?.id ?? null,
  })));
  const any = lists.some((l) => l.items.length > 0);
  return (
    <PortalFrame user={user}>
      <PageHeader title="Getting started" description="A few things that help Red Cherry get your work right from the start." />
      <div className="mb-6"><Notice>{ONBOARDING_NOTICE}</Notice></div>
      {!any && <EmptyState title="Nothing to set up right now" />}
      <div className="space-y-6">
        {lists.flatMap((l) => l.items.map((o) => {
          const p = progress(o);
          return (
            <Card key={o.id} data-testid="onboarding">
              <CardTitle action={<span className="text-sm text-ink-soft" data-testid="onboarding-progress">{p.done} of {p.total} done</span>}>
                {o.name}{orgs.length > 1 ? ` · ${l.org.name}` : ''}</CardTitle>
              {o.completed_at && <div className="mb-3"><Notice tone="success">All done {formatDateTime(o.completed_at)} — thank you!</Notice></div>}
              {!l.manager && <p className="mb-2 text-sm text-ink-soft">Your organisation’s managers can tick these off. You can see what’s been done.</p>}
              <OnboardingTasks tasks={o.tasks} canEdit={l.manager} profileId={l.profile} maxMb={maxUploadMb()} />
            </Card>
          );
        }))}
      </div>
    </PortalFrame>
  );
}
