import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, CardTitle, EmptyState, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDate } from '@/lib/labels';
import { createClient } from '@/lib/supabase/server';
import { CreateOrganisationForm } from '../forms';

export const metadata: Metadata = { title: 'Clients' };

export default async function OrganisationsPage() {
  await requireAdmin();
  const supabase = await createClient();
  const { data: orgs } = await supabase.from('organisations')
    .select('id, name, slug, status, created_at, organisation_memberships(count), projects(count), invitations(count)')
    .order('name');

  return (
    <>
      <PageHeader eyebrow="Administration" title="Client organisations" description="Each organisation's projects, files and people are completely separated from every other client." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardTitle>All clients</CardTitle>
          {(orgs ?? []).length === 0 ? <EmptyState title="No client organisations yet">Create the first one using the form.</EmptyState> : (
            <ul className="divide-y divide-line">
              {orgs!.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/organisations/${o.id}`} className="-mx-3 flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3.5 hover:bg-cherry-50/60">
                    <span>
                      <span className="block font-medium">{o.name}</span>
                      <span className="text-xs text-ink-faint">
                        {o.organisation_memberships[0]?.count ?? 0} members · {o.projects[0]?.count ?? 0} projects · since {formatDate(o.created_at)}
                      </span>
                    </span>
                    {o.status === 'active' ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Archived</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardTitle>New client organisation</CardTitle>
          <CreateOrganisationForm />
        </Card>
      </div>
    </>
  );
}
