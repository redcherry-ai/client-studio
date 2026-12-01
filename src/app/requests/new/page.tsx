import type { Metadata } from 'next';
import { PortalFrame } from '@/components/portal-frame';
import { Stepper } from '@/components/requests';
import { Card, Notice, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { DetailsForm } from '../forms';

export const metadata: Metadata = { title: 'New job request' };

export default async function NewRequestPage() {
  const user = await requireUser();
  const orgs = user.memberships.filter((m) => m.role === 'client_manager').map((m) => m.organisation);
  const supabase = await createClient();
  const { data: categories } = await supabase.from('project_categories').select('id, name').eq('is_active', true).order('sort_order');
  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow="New job request" title="Tell us about your project" description="It takes a few minutes. You can save a draft at any step and come back later." />
      <Stepper current="details" />
      {orgs.length === 0 ? <Notice>New job requests are submitted by your organisation&apos;s Client Managers.</Notice> : (
        <Card className="max-w-3xl"><DetailsForm categories={categories ?? []} organisations={orgs} /></Card>
      )}
    </PortalFrame>
  );
}
