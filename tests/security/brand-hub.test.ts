/**
 * Enhancement E2a (spec v1.5 §4) — Brand Hub. Database / API / storage level.
 * Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];
let brandA: string;
let brandB: string;
let categoryId: string;

beforeAll(async () => {
  w = await buildWorld();
  brandA = (await service.from('brand_profiles').select('id').eq('organisation_id', w.orgA.id).eq('is_default', true).single()).data!.id;
  brandB = (await service.from('brand_profiles').select('id').eq('organisation_id', w.orgB.id).eq('is_default', true).single()).data!.id;
  categoryId = (await service.from('project_categories').select('id').eq('name', 'Other').single()).data!.id; // no template of its own → General (no required questions)
});

/** Upload through the real slot function, then simulate the scan releasing it. */
async function brandFile(c: Client, profile: string, name = `logo-${randomUUID().slice(0, 6)}.svg`) {
  const slot = await c.rpc('create_brand_upload_slot', { p_brand_profile_id: profile, p_filename: name, p_size_bytes: 2048 });
  if (slot.error) return { error: slot.error.message, id: '' };
  const id = (slot.data as Array<{ file_id: string }>)[0].file_id;
  await service.from('project_files').update({ status: 'available', scan_status: 'clean', bucket: 'project-files', sha256: 'a'.repeat(64) }).eq('id', id).throwOnError();
  return { error: null, id };
}
async function asset(c: Client, profile: string, title = 'Primary logo') {
  const f = await brandFile(c, profile);
  const r = await c.rpc('add_brand_asset', { p_brand_profile_id: profile, p_section: 'logo', p_title: title, p_file_id: f.id, p_variant: 'Primary', p_usage: 'both' });
  expect(r.error).toBeNull();
  return { asset: r.data as { id: string; status: string; current_version_id: string }, file: f.id };
}

describe('brand profiles', () => {
  it('every organisation gets one default brand; other organisations and visitors see nothing', async () => {
    expect((await w.managerA.client.from('brand_profiles').select('id, is_default')).data).toEqual([{ id: brandA, is_default: true }]);
    expect((await w.contributorA.client.from('brand_profiles').select('id')).data).toEqual([{ id: brandA }]);
    expect((await w.managerB.client.from('brand_profiles').select('id').eq('id', brandA)).data).toEqual([]);
    expect((await anonClient().from('brand_profiles').select('id')).data ?? []).toEqual([]);
  });

  it('only Red Cherry creates brands and restricts them; a restricted brand is visible only to its named members', async () => {
    expect((await w.managerA.client.from('brand_profiles').insert({ organisation_id: w.orgA.id, name: 'Rogue brand' })).error).not.toBeNull();
    const r = await w.admin.client.from('brand_profiles').insert({ organisation_id: w.orgA.id, name: 'Alpha Kids range', restricted: true }).select('id').single();
    expect(r.error).toBeNull();
    const kids = r.data!.id;
    expect((await w.managerA.client.from('brand_profiles').select('id').eq('id', kids)).data).toEqual([]);
    await w.admin.client.from('brand_profile_members').insert({ brand_profile_id: kids, organisation_id: w.orgA.id, user_id: w.contributorA.id }).throwOnError();
    expect((await w.contributorA.client.from('brand_profiles').select('id').eq('id', kids)).data).toEqual([{ id: kids }]);
    expect((await w.managerA.client.from('brand_profiles').select('id').eq('id', kids)).data).toEqual([]);
    const { asset: a, file } = await asset(w.admin.client, kids, 'Kids logo');
    expect((await w.managerA.client.from('brand_assets').select('id').eq('id', a.id)).data).toEqual([]);
    expect((await w.managerA.client.from('project_files').select('id').eq('id', file)).data).toEqual([]);
    expect((await w.contributorA.client.from('project_files').select('id').eq('id', file)).data).toHaveLength(1);
    // Members of another organisation cannot be added.
    expect((await w.admin.client.from('brand_profile_members').insert({ brand_profile_id: kids, organisation_id: w.orgA.id, user_id: w.managerB.id })).error).not.toBeNull();
  });
});

describe('assets', () => {
  it('a client manager adds a reusable asset; it awaits Red Cherry verification, which is notified', async () => {
    const { asset: a } = await asset(w.managerA.client, brandA);
    expect(a.status).toBe('pending_verification');
    expect((await service.from('notification_outbox').select('template').like('dedupe_key', `brand-asset:${a.id}%`)).data!.every((m) => m.template === 'admin_brand_asset_pending')).toBe(true);
    expect((await w.managerA.client.rpc('set_brand_asset_status', { p_asset_id: a.id, p_status: 'approved' })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('set_brand_asset_status', { p_asset_id: a.id, p_status: 'approved' })).data).toMatchObject({ status: 'approved', verified_by: w.admin.id });
  });

  it('contributors view and select but cannot add; managers cannot edit when the brand is locked; other organisations never', async () => {
    expect((await brandFile(w.contributorA.client, brandA)).error).toBe('not_authorised');
    expect((await brandFile(w.managerB.client, brandA)).error).toBe('not_authorised');
    expect((await w.contributorA.client.from('brand_colours').insert({ organisation_id: w.orgA.id, brand_profile_id: brandA, name: 'Red', hex: '#C6012B' })).error).not.toBeNull();
    await service.from('brand_profiles').update({ clients_can_edit: false }).eq('id', brandA).throwOnError();
    expect((await brandFile(w.managerA.client, brandA)).error).toBe('not_authorised');
    await service.from('brand_profiles').update({ clients_can_edit: true }).eq('id', brandA).throwOnError();
  });

  it('uploads keep the 50 MB limit and the file-type rules', async () => {
    const big = await w.managerA.client.rpc('create_brand_upload_slot', { p_brand_profile_id: brandA, p_filename: 'logo.ai', p_size_bytes: 52428801 });
    expect(big.error?.message).toBe('upload_too_large');
    expect((await w.managerA.client.rpc('create_brand_upload_slot', { p_brand_profile_id: brandA, p_filename: 'logo.ai', p_size_bytes: 52428800 })).error).toBeNull();
    expect((await w.managerA.client.rpc('create_brand_upload_slot', { p_brand_profile_id: brandA, p_filename: 'run.exe', p_size_bytes: 10 })).error?.message).toBe('upload_type_not_allowed');
  });

  it('a file must be the caller’s own upload to this brand, and is used by one asset only', async () => {
    const mine = await brandFile(w.managerA.client, brandA);
    const theirs = await brandFile(w.admin.client, brandA);
    expect((await w.managerA.client.rpc('add_brand_asset', { p_brand_profile_id: brandA, p_section: 'logo', p_title: 'x', p_file_id: theirs.id })).error?.message).toBe('invalid_brand_file');
    expect((await w.managerA.client.rpc('add_brand_asset', { p_brand_profile_id: brandA, p_section: 'logo', p_title: 'x', p_file_id: w.fileA1.id })).error?.message).toBe('invalid_brand_file');
    expect((await w.managerA.client.rpc('add_brand_asset', { p_brand_profile_id: brandA, p_section: 'logo', p_title: 'x', p_file_id: mine.id })).error).toBeNull();
    expect((await w.managerA.client.rpc('add_brand_asset', { p_brand_profile_id: brandA, p_section: 'logo', p_title: 'y', p_file_id: mine.id })).error?.message).toBe('invalid_brand_file');
  });

  it('colours are validated; values are never invented', async () => {
    expect((await w.managerA.client.from('brand_colours').insert({ organisation_id: w.orgA.id, brand_profile_id: brandA, name: 'Cherry', hex: 'red' })).error?.code).toBe('23514');
    const ok = await w.managerA.client.from('brand_colours').insert({ organisation_id: w.orgA.id, brand_profile_id: brandA, name: 'Cherry', hex: '#C6012B', rgb: '198, 1, 43', role: 'primary' }).select().single();
    expect(ok.error).toBeNull();
    expect(ok.data).toMatchObject({ cmyk: null, pantone: null }); // nothing is derived automatically
    expect((await w.managerB.client.from('brand_colours').select('id').eq('id', ok.data!.id)).data).toEqual([]);
    expect((await w.managerA.client.from('brand_typography').insert({ organisation_id: w.orgA.id, brand_profile_id: brandA, family: 'DM Sans', source_url: 'javascript:alert(1)' })).error?.code).toBe('23514');
  });
});

describe('reuse in job requests and projects', () => {
  it('referencing pins the exact version, copies no file, and survives a later replacement and submission', async () => {
    const { asset: a } = await asset(w.admin.client, brandA, 'Logo for reuse');
    const filesBefore = (await service.from('project_files').select('*', { count: 'exact', head: true }).eq('organisation_id', w.orgA.id)).count;
    const req = (await w.managerA.client.from('job_requests').insert({
      organisation_id: w.orgA.id, title: 'Summer flyer', idempotency_key: randomUUID(), category_id: categoryId,
      deliverables: 'A5 flyer', intended_use: 'Counter display', description: 'A bright summer flyer for the new iced range, with prices.',
    }).select('id').single()).data!;
    const ref = await w.managerA.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_job_request_id: req.id });
    expect(ref.error).toBeNull();
    expect(ref.data.asset_version_id).toBe(a.current_version_id);
    expect((await service.from('project_files').select('*', { count: 'exact', head: true }).eq('organisation_id', w.orgA.id)).count).toBe(filesBefore);

    // Replace the logo: version 2 becomes current, the request still points at version 1.
    const f2 = await brandFile(w.admin.client, brandA);
    const v2 = await w.admin.client.rpc('add_brand_asset_version', { p_asset_id: a.id, p_file_id: f2.id, p_note: 'Refreshed wordmark' });
    expect(v2.data).toMatchObject({ version_number: 2 });
    expect((await service.from('project_brand_asset_references').select('asset_version_id').eq('id', ref.data.id).single()).data!.asset_version_id).toBe(a.current_version_id);

    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: req.id })).error).toBeNull();
    const snap = (await service.from('job_requests').select('submitted_snapshot').eq('id', req.id).single()).data!.submitted_snapshot as { brand_assets: Array<{ version_number: number }> };
    expect(snap.brand_assets).toHaveLength(1);
    expect(snap.brand_assets[0].version_number).toBe(1);
    // Once submitted, references cannot be removed by the client.
    expect((await w.managerA.client.rpc('remove_brand_asset_reference', { p_reference_id: ref.data.id })).error?.message).toBe('not_authorised');
  });

  it('another organisation’s asset can never be referenced; contributors cannot reference on a request they do not own', async () => {
    const { asset: a } = await asset(w.admin.client, brandA, 'Alpha only');
    const breq = (await w.managerB.client.from('job_requests').insert({ organisation_id: w.orgB.id, title: 'Bravo job', idempotency_key: randomUUID() }).select('id').single()).data!;
    expect((await w.managerB.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_job_request_id: breq.id })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_job_request_id: breq.id })).error?.message).toBe('not_authorised');
    const areq = (await w.managerA.client.from('job_requests').insert({ organisation_id: w.orgA.id, title: 'Alpha job', idempotency_key: randomUUID() }).select('id').single()).data!;
    expect((await w.contributorA.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_job_request_id: areq.id })).error?.message).toBe('not_authorised');
    // Project reference: only on projects the caller can access.
    expect((await w.contributorA.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_project_id: w.projA2.id })).error?.message).toBe('not_authorised');
    expect((await w.contributorA.client.rpc('reference_brand_asset', { p_asset_id: a.id, p_project_id: w.projA1.id })).error).toBeNull();
  });
});

describe('promotion and protection', () => {
  it('Red Cherry promotes a delivered file into the Hub without copying it; clients cannot', async () => {
    const id = randomUUID();
    await service.from('project_files').insert({
      id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'deliverable', bucket: 'project-files',
      object_path: `${w.orgA.id}/${id}/final.pdf`, original_filename: 'final.pdf', size_bytes: 10, status: 'available', scan_status: 'clean', sha256: 'b'.repeat(64),
    }).throwOnError();
    expect((await w.managerA.client.rpc('promote_file_to_brand_hub', { p_file_id: id, p_brand_profile_id: brandA, p_section: 'approved_creative', p_title: 'Menu board' })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('promote_file_to_brand_hub', { p_file_id: id, p_brand_profile_id: brandB, p_section: 'approved_creative', p_title: 'x' })).error?.message).toBe('invalid_brand_file');
    const r = await w.admin.client.rpc('promote_file_to_brand_hub', { p_file_id: id, p_brand_profile_id: brandA, p_section: 'approved_creative', p_title: 'Menu board' });
    expect(r.data).toMatchObject({ status: 'approved', source_project_id: w.projA1.id });
    expect((await service.from('brand_asset_versions').select('file_id').eq('asset_id', r.data.id).single()).data!.file_id).toBe(id);
  });

  it('files used by the Brand Hub or by approval records cannot be deleted; asset history is append-only', async () => {
    const { asset: a, file } = await asset(w.admin.client, brandA, 'Protected');
    expect((await w.admin.client.rpc('remove_file', { p_file_id: file })).error?.message).toMatch(/file_in_use/);
    expect((await service.from('project_files').update({ status: 'deleted' }).eq('id', file)).error?.message).toMatch(/file_in_use/);
    expect((await service.from('brand_asset_versions').delete().eq('asset_id', a.id)).error).not.toBeNull();
    expect((await w.managerA.client.from('brand_assets').update({ title: 'hijack' }).eq('id', a.id).select()).data ?? []).toEqual([]);
  });

  it('Brand Hub downloads are audited', async () => {
    const { file } = await asset(w.admin.client, brandA, 'Audited');
    expect((await w.contributorA.client.rpc('record_file_download', { p_file_id: file })).data).toBe(true);
    expect((await w.managerB.client.rpc('record_file_download', { p_file_id: file })).data).toBe(false);
  });
});
