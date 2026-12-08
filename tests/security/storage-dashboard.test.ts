/**
 * Enhancement E4c — storage dashboard, allowance warnings and read-only
 * cleanup candidates. Database / API level. Fictional data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, directVersion, proofPackage, service, type World } from './fixtures';

let w: World;
let originalAllowance: number;

type Usage = {
  total_bytes: number; object_count: number; allowance_bytes: number; source: string;
  by_organisation: Array<{ organisation_id: string; bytes: number; objects: number }>;
  by_category: Array<{ category: string; bytes: number }>;
  by_project: Array<{ project_id: string; bytes: number }>;
};

async function stored(org: string, project: string, by: string, name: string, size: number, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  const path = `${org}/${id}/${name}`;
  await service.storage.from('project-files').upload(path, new Uint8Array(size).fill(7), { contentType: 'application/octet-stream' })
    .then((r) => { if (r.error) throw r.error; });
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: by, category: 'source', bucket: 'project-files', object_path: path,
    original_filename: name, mime_type: 'application/octet-stream', size_bytes: size, sha256: 'b'.repeat(64),
    status: 'available', scan_status: 'clean', ...extra,
  }).throwOnError();
  return id;
}

const otherCategory = async () => (await service.from('project_categories').select('id').eq('name', 'Other').single()).data!.id as string;
const usage = async () => (await w.admin.client.rpc('admin_storage_usage').throwOnError()).data as Usage;
const setAllowance = (bytes: number) => service.from('app_settings').update({ storage_allowance_bytes: bytes }).eq('id', true).throwOnError();
const warningMail = async (since: string) =>
  (await service.from('notification_outbox').select('payload, recipient_user_id').eq('template', 'admin_storage_warning').gte('created_at', since)).data!;

beforeAll(async () => {
  w = await buildWorld();
  originalAllowance = (await service.from('app_settings').select('storage_allowance_bytes').single()).data!.storage_allowance_bytes;
}, 60_000);
afterAll(async () => {
  await setAllowance(originalAllowance);
  await service.from('storage_alerts').delete().gte('threshold', 0);
});

describe('who can see storage figures', () => {
  it('clients cannot read usage, cleanup candidates, snapshots or warnings, nor change the allowance or take a snapshot', async () => {
    for (const u of [w.managerA, w.contributorA, w.approverB]) {
      expect((await u.client.rpc('admin_storage_usage')).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('storage_cleanup_candidates')).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('set_storage_allowance', { p_bytes: 2 * 1024 ** 3 })).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('take_storage_snapshot')).error).toBeTruthy();
      expect((await u.client.from('storage_snapshots').select('*')).data).toEqual([]);
      expect((await u.client.from('storage_alerts').select('*')).data).toEqual([]);
    }
    expect((await w.admin.client.rpc('take_storage_snapshot')).error).toBeTruthy(); // scheduled job / service role only
  });

  it('the allowance is validated and its change is logged', async () => {
    expect((await w.admin.client.rpc('set_storage_allowance', { p_bytes: 10 })).error?.message).toBe('invalid_allowance');
    await w.admin.client.rpc('set_storage_allowance', { p_bytes: 200 * 1024 ** 3 }).throwOnError();
    expect((await service.from('app_settings').select('storage_allowance_bytes').single()).data!.storage_allowance_bytes).toBe(200 * 1024 ** 3);
    const log = (await service.from('activity_events').select('actor_id').eq('event_type', 'storage.allowance_changed').order('id', { ascending: false }).limit(1)).data!;
    expect(log[0].actor_id).toBe(w.admin.id);
  });
});

describe('usage figures', () => {
  it('come from the stored objects, by client, project and type; a file reused in another request is counted once', async () => {
    const before = await usage();
    expect(before.source).toBe('storage.objects');
    const orgBefore = before.by_organisation.find((o) => o.organisation_id === w.orgB.id) ?? { bytes: 0, objects: 0 };

    const fileId = await stored(w.orgB.id, w.projB1.id, w.admin.id, 'reused-logo.pdf', 5000);
    // Reuse the same file in a job request (the E2 "reuse a previous file" path).
    const req = (await w.managerB.client.from('job_requests').insert({
      organisation_id: w.orgB.id, title: 'Reuse test', idempotency_key: randomUUID(), category_id: await otherCategory(),
      description: 'A fictional request that reuses a stored logo.', deliverables: 'One flyer', intended_use: 'Print',
    }).select('id').single().throwOnError()).data!;
    await service.from('job_request_file_references').insert({ job_request_id: req.id, organisation_id: w.orgB.id, file_id: fileId }).throwOnError();

    const after = await usage();
    const org = after.by_organisation.find((o) => o.organisation_id === w.orgB.id)!;
    expect(org.bytes - orgBefore.bytes).toBe(5000);
    expect(org.objects - orgBefore.objects).toBe(1);
    expect(after.total_bytes - before.total_bytes).toBe(5000);
    expect(after.by_project.find((p) => p.project_id === w.projB1.id)!.bytes).toBeGreaterThanOrEqual(5000);
    expect(after.by_category.find((c) => c.category === 'source')!.bytes).toBeGreaterThanOrEqual(5000);
  });
});

describe('allowance warnings', () => {
  it('70 / 85 / 95 % warnings are emailed once each, and again only after usage falls back below', async () => {
    const since = new Date(Date.now() - 1000).toISOString();
    await service.from('storage_alerts').delete().gte('threshold', 0);
    const total = (await usage()).total_bytes;
    expect(total).toBeGreaterThan(0);

    await setAllowance(Math.ceil(total / 0.75));                 // ~75 %
    let r = (await service.rpc('take_storage_snapshot').throwOnError()).data as { raised: number[] };
    expect(r.raised).toEqual([70]);
    r = (await service.rpc('take_storage_snapshot').throwOnError()).data as { raised: number[] };
    expect(r.raised).toEqual([]);                                // not repeated
    let mail = await warningMail(since);
    const admins = new Set(mail.map((m) => m.recipient_user_id));
    expect(mail.length).toBe(admins.size);                       // one per administrator
    expect(mail.every((m) => (m.payload as { threshold: number }).threshold === 70)).toBe(true);

    await setAllowance(Math.ceil(total / 0.97));                 // ~97 %: 85 and 95 crossed together, one email (95)
    r = (await service.rpc('take_storage_snapshot').throwOnError()).data as { raised: number[] };
    expect(r.raised).toEqual([85, 95]);
    mail = await warningMail(since);
    expect(mail.length).toBe(admins.size * 2);
    expect(mail.filter((m) => (m.payload as { threshold: number }).threshold === 95).length).toBe(admins.size);
    expect((await service.from('storage_alerts').select('threshold').order('threshold')).data!.map((a) => a.threshold)).toEqual([70, 85, 95]);

    await setAllowance(Math.ceil(total / 0.5));                  // back to ~50 %: warnings cleared
    r = (await service.rpc('take_storage_snapshot').throwOnError()).data as { raised: number[] };
    expect((await service.from('storage_alerts').select('threshold')).data).toEqual([]);

    await setAllowance(Math.ceil(total / 0.75));                 // rises again: warned again
    r = (await service.rpc('take_storage_snapshot').throwOnError()).data as { raised: number[] };
    expect(r.raised).toEqual([70]);
    expect((await warningMail(since)).length).toBe(admins.size * 3);

    const snap = (await w.admin.client.from('storage_snapshots').select('total_bytes, allowance_bytes').order('taken_on', { ascending: false }).limit(1)).data!;
    expect(snap[0].total_bytes).toBe(total);                     // one row per NZ day, refreshed
  });
});

describe('cleanup candidates', () => {
  it('lists abandoned and rejected uploads, read-only, and never approval evidence or artwork versions', async () => {
    const old = new Date(Date.now() - 3 * 86400_000).toISOString();
    const abandoned = randomUUID();
    await service.from('project_files').insert({
      id: abandoned, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.managerA.id, category: 'source', bucket: 'quarantine',
      object_path: `${w.orgA.id}/${abandoned}/never-finished.pdf`, original_filename: 'never-finished.pdf', size_bytes: 900, created_at: old,
    }).throwOnError();
    const rejected = await stored(w.orgA.id, w.projA1.id, w.managerA.id, 'rejected.pdf', 300, { status: 'rejected', scan_status: 'infected' });

    // A stored proof that became an artwork version must never be offered, even if marked removed.
    const proof = await stored(w.orgA.id, w.projA1.id, w.admin.id, 'approved-proof.pdf', 400, { category: 'proof' });
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Cleanup test');
    await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [proof], by: w.admin.id });
    await service.from('project_files').update({ status: 'deleted', deleted_at: new Date().toISOString() }).eq('id', proof);

    const list = (await w.admin.client.rpc('storage_cleanup_candidates').throwOnError()).data as Array<{ reason: string; file_id: string | null }>;
    expect(list.find((c) => c.file_id === abandoned)?.reason).toBe('abandoned_upload');
    expect(list.find((c) => c.file_id === rejected)?.reason).toBe('rejected_upload');
    expect(list.some((c) => c.file_id === proof)).toBe(false);
    expect(list.some((c) => c.file_id === w.fileA1.id)).toBe(false);

    // Listing deletes nothing.
    expect((await service.from('project_files').select('id').in('id', [abandoned, rejected, proof])).data!.length).toBe(3);
  });
});
