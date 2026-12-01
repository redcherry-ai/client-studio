import type { Metadata } from 'next';
import Link from 'next/link';
import { ProofStatusBadge } from '@/components/proofs';
import { Badge, Card, EmptyState, PageHeader, SelectField, buttonStyles } from '@/components/ui';
import { requireAdmin } from '@/lib/auth/dal';
import { formatDateTime } from '@/lib/labels';
import { PROOF_STATUS_LABELS } from '@/lib/proofs';
import { createClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Proofs' };

type Search = { status?: string; org?: string; type?: string };
const ORDER: Record<string, number> = { changes_requested: 0, approved: 1, draft: 2, awaiting_client_review: 3, archived: 4 };
const LAUNCH: Record<string, string> = { not_ready: 'Not launched', ready_for_launch: 'Ready for launch', launched: 'Launched' };

export default async function AdminProofsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin();
  const { status = '', org, type } = await searchParams;
  const supabase = await createClient();
  let q = supabase.from('proof_packages')
    .select('id, title, status, proof_type, launch_status, updated_at, project:projects!inner(id, title, reference, organisation:organisations!inner(id, name)), current:artwork_versions!proof_packages_current_version_fk(version_number, published_at), finals:package_final_files(file_id)')
    .neq('status', 'archived');
  if (status && status in PROOF_STATUS_LABELS) q = q.eq('status', status as never);
  if (org) q = q.eq('organisation_id', org);
  if (type === 'artwork' || type === 'website_preview') q = q.eq('proof_type', type);
  const [{ data }, { data: orgs }] = await Promise.all([q.order('updated_at', { ascending: false }).limit(300), supabase.from('organisations').select('id, name').order('name')]);
  // What needs Red Cherry first: changes requested, then approved work to deliver or launch.
  const rows = [...(data ?? [])].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));

  const next = (p: (typeof rows)[number]) => {
    if (p.status === 'changes_requested') return 'Revise and publish a new version';
    if (p.status === 'draft') return 'Finish and publish the first version';
    if (p.status === 'awaiting_client_review') return 'Waiting on the client';
    if (p.status === 'approved' && p.proof_type === 'artwork') return (p.finals ?? []).length ? 'Final files sent' : 'Send the final files';
    if (p.status === 'approved') return p.launch_status === 'launched' ? 'Live' : p.launch_status === 'ready_for_launch' ? 'Launch the website' : 'Complete the launch checklist';
    return '';
  };

  return (
    <>
      <PageHeader eyebrow="Administration" title="Proofs" description="Every artwork proof and website preview across clients. Work waiting on Red Cherry is listed first." />
      <Card className="mb-6">
        <form method="get" className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <SelectField label="Status" name="status" defaultValue={status}>
            <option value="">All open proofs</option>
            {Object.entries(PROOF_STATUS_LABELS).filter(([k]) => k !== 'archived').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <SelectField label="Client" name="org" defaultValue={org ?? ''}>
            <option value="">All clients</option>
            {(orgs ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </SelectField>
          <SelectField label="Type" name="type" defaultValue={type ?? ''}>
            <option value="">Artwork and websites</option>
            <option value="artwork">Artwork proofs</option>
            <option value="website_preview">Website previews</option>
          </SelectField>
          <button className={buttonStyles.secondary}>Apply</button>
        </form>
      </Card>
      <Card>
        {rows.length === 0 ? <EmptyState title="No proofs match" /> : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink-faint">
                <tr>{['Proof', 'Client', 'Version', 'Status', 'Next step', 'Updated'].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((p) => (
                  <tr key={p.id} className="align-top hover:bg-cherry-50/40" data-testid="proof-row">
                    <td className="px-2 py-3"><Link href={`/admin/projects/${p.project.id}/proofs/${p.id}`} className="font-medium hover:text-cherry-800">{p.title}</Link>
                      <p className="text-xs text-ink-faint">{p.project.title} · {p.project.reference}</p></td>
                    <td className="px-2 py-3">{p.project.organisation.name}</td>
                    <td className="px-2 py-3 tabular-nums">{p.current ? `v${p.current.version_number}` : '—'}</td>
                    <td className="px-2 py-3"><span className="flex flex-wrap gap-1"><ProofStatusBadge status={p.status} />
                      {p.proof_type === 'website_preview' && <Badge>{p.status === 'approved' ? LAUNCH[p.launch_status] : 'Website'}</Badge>}</span></td>
                    <td className="px-2 py-3 text-ink-soft">{next(p)}</td>
                    <td className="px-2 py-3 text-ink-soft">{formatDateTime(p.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
