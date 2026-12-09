import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BrandHubView } from '@/components/brand-hub';
import { BrandMemberToggle, BrandSettingsForm } from '@/components/brand-hub-client';
import { Card, CardTitle, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { loadBrandHub } from '@/lib/brand';
import { ROLE_LABELS } from '@/lib/labels';
import { maxUploadMb } from '@/lib/uploads';
import { createClient } from '@/lib/supabase/server';
import { NewBrandForm } from './forms';

export const metadata: Metadata = { title: 'Brand Hub' };

export default async function AdminBrandHubPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ brand?: string; archived?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const { brand, archived } = await searchParams;
  const supabase = await createClient();
  const { data: org } = await supabase.from('organisations').select('id, name').eq('id', id).maybeSingle();
  if (!org) notFound();
  const hub = await loadBrandHub(supabase, id, brand);
  const [{ data: members }, { data: brandMembers }] = await Promise.all([
    supabase.from('organisation_memberships').select('user_id, role, user:profiles!organisation_memberships_user_id_fkey!inner(full_name, email)').eq('organisation_id', id).eq('status', 'active'),
    hub.profile ? supabase.from('brand_profile_members').select('user_id').eq('brand_profile_id', hub.profile.id) : Promise.resolve({ data: [] as { user_id: string }[] }),
  ]);
  const inBrand = new Set((brandMembers ?? []).map((m) => m.user_id));
  const pending = hub.assets.filter((a) => a.status === 'pending_verification').length;

  return (
    <>
      <p className="mb-4 text-sm"><Link href={`/admin/organisations/${id}`} className="text-ink-soft hover:text-cherry-800">← {org.name}</Link></p>
      <PageHeader eyebrow={org.name} title="Brand Hub" description={pending ? `${pending} client upload${pending === 1 ? '' : 's'} awaiting your check.` : 'Logos, colours, fonts, guidelines and approved creative for this client.'} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <BrandHubView hub={hub} basePath={`/admin/organisations/${id}/brand`} canEdit admin maxMb={maxUploadMb()} showArchived={archived === '1'} />
        </div>
        <div className="space-y-6">
          {hub.profile && (
            <Card>
              <CardTitle>{hub.profile.name}: settings</CardTitle>
              <BrandSettingsForm profileId={hub.profile.id} restricted={hub.profile.restricted} clientsCanEdit={hub.profile.clients_can_edit} />
              {hub.profile.restricted && (
                <div className="mt-4 space-y-1">
                  <p className="text-sm font-medium">Who can see this brand</p>
                  {(members ?? []).map((m) => (
                    <BrandMemberToggle key={m.user_id} profileId={hub.profile!.id} orgId={id} userId={m.user_id} member={inBrand.has(m.user_id)}
                      name={`${m.user.full_name ?? m.user.email} · ${ROLE_LABELS[m.role as keyof typeof ROLE_LABELS]}`} />
                  ))}
                </div>
              )}
            </Card>
          )}
          <Card>
            <CardTitle>Add another brand</CardTitle>
            <p className="mb-3 text-sm text-ink-soft">Only for clients with more than one brand, such as a parent company or product range. Most clients need just one.</p>
            <NewBrandForm orgId={id} />
          </Card>
        </div>
      </div>
    </>
  );
}
