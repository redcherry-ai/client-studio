import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { BrandHubView } from '@/components/brand-hub';
import { PortalFrame } from '@/components/portal-frame';
import { EmptyState, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/auth/dal';
import { loadBrandHub } from '@/lib/brand';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Brand Hub' };

export default async function BrandHubPage({ searchParams }: { searchParams: Promise<{ org?: string; brand?: string; archived?: string }> }) {
  const user = await requireUser();
  if (user.isAdmin) redirect('/admin/organisations');
  const { org, brand, archived } = await searchParams;
  const membership = user.memberships.find((m) => m.organisation.id === org) ?? user.memberships[0];
  if (!membership) {
    return <PortalFrame user={user}><EmptyState title="No organisation">Your account is not linked to an organisation yet.</EmptyState></PortalFrame>;
  }
  const supabase = await createClient();
  const hub = await loadBrandHub(supabase, membership.organisation.id, brand);
  const canEdit = !!hub.profile && hub.profile.clients_can_edit && membership.role === 'client_manager';

  return (
    <PortalFrame user={user}>
      <PageHeader eyebrow={membership.organisation.name} title="Brand Hub"
        description={canEdit
          ? 'Your logos, colours, fonts and guidelines in one place. Add them once and reuse them in every job request.'
          : 'Your logos, colours, fonts and guidelines in one place. You can download them and use them in job requests.'} />
      {user.memberships.length > 1 && (
        <nav className="mb-6 flex flex-wrap gap-2 text-sm" aria-label="Organisations">
          {user.memberships.map((m) => <a key={m.id} href={`/brand?org=${m.organisation.id}`} className={`rounded-full border px-3 py-1.5 ${m.id === membership.id ? 'border-cherry-600 bg-cherry-50' : 'border-line'}`}>{m.organisation.name}</a>)}
        </nav>
      )}
      <BrandHubView hub={hub} basePath="/brand" canEdit={canEdit} admin={false} maxMb={maxUploadMb()} showArchived={archived === '1'} />
    </PortalFrame>
  );
}
