import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CompareVersions, pickPair } from '@/components/compare';
import { Notice, PageHeader } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { loadPackage, loadPreviews } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Compare versions' };

export default async function AdminComparePage({ params, searchParams }: { params: Promise<{ id: string; pkg: string }>; searchParams: Promise<{ a?: string; b?: string }> }) {
  await requireAdmin();
  const { id, pkg: pkgId } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const pkg = await loadPackage(supabase, pkgId);
  if (!pkg || pkg.project_id !== id || pkg.proof_type === 'concept_selection') notFound();
  const versions = pkg.versions; // Red Cherry can also compare the draft with what the client has now
  const pair = pickPair(versions, sp.a, sp.b);
  const previews = pair ? await loadPreviews(supabase, pair.flatMap((v) => v.files.map((f) => f.file_id))) : new Map();
  return (
    <>
      <p className="mb-4 text-sm"><Link href={`/admin/projects/${id}/proofs/${pkgId}`} className="text-ink-soft hover:text-cherry-800">← {pkg.title}</Link></p>
      <PageHeader eyebrow="Compare versions" title={pkg.title} />
      {pair ? <CompareVersions versions={versions} a={pair[0]} b={pair[1]} previews={previews} website={pkg.proof_type === 'website_preview'} action={`/admin/projects/${id}/proofs/${pkgId}/compare`} />
        : <Notice>There is only one version so far, so there is nothing to compare yet.</Notice>}
    </>
  );
}
