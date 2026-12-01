import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { ProjectForm } from '../forms';

export const metadata: Metadata = { title: 'New project' };

export default async function NewProjectPage() {
  const me = await requireAdmin();
  const supabase = await createClient();
  const [{ data: orgs }, { data: categories }, { data: admins }] = await Promise.all([
    supabase.from('organisations').select('id, name').eq('status', 'active').order('name'),
    supabase.from('project_categories').select('id, name').eq('is_active', true).order('sort_order'),
    supabase.from('profiles').select('id, full_name, email').eq('is_admin', true).eq('status', 'active'),
  ]);
  return (
    <>
      <p className="mb-4 text-sm"><Link href="/admin/projects" className="text-ink-soft hover:text-cherry-800">← All projects</Link></p>
      <PageHeader eyebrow="Administration" title="New project" description="Create a project directly, without a job request." />
      <Card className="max-w-3xl">
        <ProjectForm projectId={null} initial={{ assigned_admin_id: me.id, status: 'accepted' }} categories={categories ?? []}
          admins={(admins ?? []).map((a) => ({ id: a.id, name: a.full_name ?? a.email }))} organisations={orgs ?? []} />
      </Card>
    </>
  );
}
