/**
 * Enhancement E2c (spec v1.5 §6) — duplicate previous job requests.
 * Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];
let social: string;
let brandA: string;

beforeAll(async () => {
  w = await buildWorld();
  social = (await service.from('project_categories').select('id').eq('name', 'Social Media & Digital').single()).data!.id;
  brandA = (await service.from('brand_profiles').select('id').eq('organisation_id', w.orgA.id).eq('is_default', true).single()).data!.id;
});

async function file(requestId: string, category: string, name: string) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: w.orgA.id, job_request_id: requestId, uploaded_by: w.managerA.id, category, bucket: 'project-files',
    object_path: `${w.orgA.id}/${id}/${name}`, original_filename: name, size_bytes: 100, status: 'available', scan_status: 'clean', sha256: 'e'.repeat(64),
  }).throwOnError();
  return id;
}
async function brandAsset(title: string) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: w.orgA.id, brand_profile_id: brandA, uploaded_by: w.admin.id, category: 'brand_asset', bucket: 'project-files',
    object_path: `${w.orgA.id}/${id}/logo.png`, original_filename: 'logo.png', size_bytes: 10, status: 'available', scan_status: 'clean',
  }).throwOnError();
  return (await w.admin.client.rpc('add_brand_asset', { p_brand_profile_id: brandA, p_section: 'logo', p_title: title, p_file_id: id })).data as { id: string; current_version_id: string };
}

/** A submitted request with answers, a brand asset, a mood board (link + image) and an attachment. */
async function submittedRequest() {
  const a = w.managerA.client;
  const req = (await a.from('job_requests').insert({
    organisation_id: w.orgA.id, title: 'Spring social campaign', idempotency_key: randomUUID(), category_id: social,
    deliverables: '6 Instagram posts', intended_use: 'Instagram', briefing_method: 'both', preferred_deadline: '2026-12-20',
    description: 'Bright posts announcing the spring menu, with the new cold brew front and centre.',
  }).select('id').single()).data!;
  const attachment = await file(req.id, 'request_attachment', 'menu-copy.pdf');
  const image = await file(req.id, 'moodboard_image', 'inspo.jpg');
  const board = (await service.from('project_moodboards').insert({ organisation_id: w.orgA.id, job_request_id: req.id, created_by: w.managerA.id }).select('id').single()).data!;
  await service.from('moodboard_items').insert([
    { organisation_id: w.orgA.id, moodboard_id: board.id, item_type: 'external_link', external_url: 'https://example.com/inspo', project_file_id: null, caption: 'Love this', created_by: w.managerA.id },
    { organisation_id: w.orgA.id, moodboard_id: board.id, item_type: 'uploaded_image', external_url: null, project_file_id: image, caption: 'Colours', created_by: w.managerA.id },
  ]).throwOnError();
  const asset = await brandAsset(`Logo ${randomUUID().slice(0, 4)}`);
  await a.rpc('reference_brand_asset', { p_asset_id: asset.id, p_job_request_id: req.id }).throwOnError();
  await a.rpc('save_brief_answers', { p_job_request_id: req.id, p_answers: { platforms: ['Instagram'], campaign_objective: 'Launch spring menu', deliverable_count: 6, publishing_deadline: '2026-12-15' } as never }).throwOnError();
  await a.rpc('submit_job_request', { p_job_request_id: req.id }).throwOnError();
  return { id: req.id, attachment, image, asset };
}
const duplicate = (c: Client, src: { request?: string; project?: string }, copy = { board: true, files: true }, key = randomUUID()) =>
  c.rpc('duplicate_job_request', { p_source_request_id: src.request as string, p_source_project_id: src.project as string, p_copy_moodboard: copy.board, p_copy_files: copy.files, p_idempotency_key: key });

describe('duplicating a request', () => {
  it('creates a new draft with reusable content, by reference, and flags dates and quantities for review', async () => {
    const src = await submittedRequest();
    const filesBefore = (await service.from('project_files').select('*', { count: 'exact', head: true }).eq('organisation_id', w.orgA.id)).count;
    const r = await duplicate(w.managerA.client, { request: src.id });
    expect(r.error).toBeNull();
    const d = r.data as Record<string, unknown> & { id: string };
    expect(d).toMatchObject({
      status: 'draft', title: 'Spring social campaign (repeat)', category_id: social, deliverables: '6 Instagram posts', briefing_method: 'both',
      preferred_deadline: null, submitted_at: null, submitted_snapshot: null, project_id: null, duplicated_from_request_id: src.id, submitted_by: w.managerA.id,
    });
    expect(d.review_keys).toEqual(expect.arrayContaining(['deliverables', 'deliverable_count', 'publishing_deadline']));
    // Answers carried over; no stored file was copied.
    expect((await service.from('job_request_brief_responses').select('answers').eq('job_request_id', d.id).single()).data!.answers)
      .toMatchObject({ platforms: ['Instagram'], campaign_objective: 'Launch spring menu', publishing_deadline: '2026-12-15' });
    expect((await service.from('project_files').select('*', { count: 'exact', head: true }).eq('organisation_id', w.orgA.id)).count).toBe(filesBefore);
    expect((await service.from('job_request_file_references').select('file_id').eq('job_request_id', d.id)).data).toEqual([{ file_id: src.attachment }]);
    const board = (await service.from('project_moodboards').select('id, status').eq('job_request_id', d.id).single()).data!;
    expect(board.status).toBe('draft');
    const items = (await service.from('moodboard_items').select('item_type, project_file_id, caption').eq('moodboard_id', board.id).order('caption')).data!;
    expect(items).toEqual([{ item_type: 'uploaded_image', project_file_id: src.image, caption: 'Colours' }, { item_type: 'external_link', project_file_id: null, caption: 'Love this' }]);
    // Brand asset referenced; the original request is untouched; nothing sent to Red Cherry yet.
    expect((await service.from('project_brand_asset_references').select('asset_version_id').eq('job_request_id', d.id)).data).toEqual([{ asset_version_id: src.asset.current_version_id }]);
    expect((await service.from('job_requests').select('status').eq('id', src.id).single()).data!.status).toBe('submitted');
    expect((await service.from('notification_outbox').select('id').like('dedupe_key', `job_request:${d.id}%`)).data).toEqual([]);
  });

  it('copies the mood board and files only when asked', async () => {
    const src = await submittedRequest();
    const d = (await duplicate(w.managerA.client, { request: src.id }, { board: false, files: false })).data as { id: string };
    expect((await service.from('project_moodboards').select('id').eq('job_request_id', d.id)).data).toEqual([]);
    expect((await service.from('job_request_file_references').select('file_id').eq('job_request_id', d.id)).data).toEqual([]);
  });

  it('uses the current version of brand assets and skips archived ones', async () => {
    const src = await submittedRequest();
    const fid = randomUUID();
    await service.from('project_files').insert({
      id: fid, organisation_id: w.orgA.id, brand_profile_id: brandA, uploaded_by: w.admin.id, category: 'brand_asset', bucket: 'project-files',
      object_path: `${w.orgA.id}/${fid}/logo-v2.png`, original_filename: 'logo-v2.png', size_bytes: 10, status: 'available', scan_status: 'clean',
    }).throwOnError();
    const v2 = (await w.admin.client.rpc('add_brand_asset_version', { p_asset_id: src.asset.id, p_file_id: fid })).data as { id: string };
    const d = (await duplicate(w.managerA.client, { request: src.id })).data as { id: string };
    expect((await service.from('project_brand_asset_references').select('asset_version_id').eq('job_request_id', d.id)).data).toEqual([{ asset_version_id: v2.id }]);
    await w.admin.client.rpc('set_brand_asset_status', { p_asset_id: src.asset.id, p_status: 'archived' }).throwOnError();
    const d2 = (await duplicate(w.managerA.client, { request: src.id })).data as { id: string };
    expect((await service.from('project_brand_asset_references').select('asset_version_id').eq('job_request_id', d2.id)).data).toEqual([]);
  });

  it('only the organisation’s managers can duplicate; never other organisations, contributors, drafts or Red Cherry', async () => {
    const src = await submittedRequest();
    expect((await duplicate(w.managerB.client, { request: src.id })).error?.message).toBe('not_authorised');
    expect((await duplicate(w.contributorA.client, { request: src.id })).error?.message).toBe('not_authorised');
    expect((await duplicate(w.admin.client, { request: src.id })).error?.message).toBe('not_authorised');
    const draft = (await w.managerA.client.from('job_requests').insert({ organisation_id: w.orgA.id, title: 'Draft', idempotency_key: randomUUID() }).select('id').single()).data!;
    expect((await duplicate(w.managerA.client, { request: draft.id })).error?.message).toBe('not_authorised');
    expect((await duplicate(w.managerB.client, { project: w.projA1.id })).error?.message).toBe('not_authorised');
  });

  it('a retry returns the same draft; a key cannot be reused by someone else', async () => {
    const src = await submittedRequest();
    const key = randomUUID();
    const [a, b] = await Promise.all([duplicate(w.managerA.client, { request: src.id }, undefined, key), duplicate(w.managerA.client, { request: src.id }, undefined, key)]);
    const ok = [a, b].filter((x) => !x.error);
    expect(ok.length).toBeGreaterThan(0);
    expect(new Set(ok.map((x) => (x.data as { id: string }).id)).size).toBe(1);
    expect((await duplicate(w.approverA.client, { request: src.id }, undefined, key)).error?.message).toBe('idempotency_key_reused');
  });

  it('reused files are visible to the new request’s team and cannot be deleted', async () => {
    const src = await submittedRequest();
    const d = (await duplicate(w.managerA.client, { request: src.id })).data as { id: string };
    expect((await w.approverA.client.from('project_files').select('id').eq('id', src.attachment)).data).toHaveLength(1); // a manager of the org
    expect((await w.managerB.client.from('project_files').select('id').eq('id', src.attachment)).data).toEqual([]);
    expect((await service.from('project_files').update({ status: 'deleted' }).eq('id', src.attachment)).error?.message).toMatch(/file_in_use/);
    // While a draft, the client can drop a reused file; once removed and unreferenced it is deletable again.
    expect((await w.managerA.client.rpc('remove_request_file_reference', { p_job_request_id: d.id, p_file_id: src.attachment })).error).toBeNull();
  });

  it('submitting the copy is a normal new request: Red Cherry is told, and the snapshot records the source and reused files', async () => {
    const src = await submittedRequest();
    const d = (await duplicate(w.managerA.client, { request: src.id })).data as { id: string };
    await w.managerA.client.from('job_requests').update({ preferred_deadline: '2027-03-01' }).eq('id', d.id).throwOnError();
    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id })).error).toBeNull();
    expect((await service.from('notification_outbox').select('template').like('dedupe_key', `job_request:${d.id}%`)).data!.every((m) => m.template === 'admin_new_job_request')).toBe(true);
    const snap = (await service.from('job_requests').select('submitted_snapshot').eq('id', d.id).single()).data!.submitted_snapshot as { duplicated_from: { request_id: string }; referenced_files: Array<{ id: string }>; request: { preferred_deadline: string } };
    expect(snap.duplicated_from.request_id).toBe(src.id);
    expect(snap.referenced_files.map((f) => f.id)).toEqual([src.attachment]);
    expect(snap.request.preferred_deadline).toBe('2027-03-01');
  });
});

describe('repeat projects (Red Cherry)', () => {
  it('Red Cherry starts a repeat project with the brief and current brand assets; nothing historical is copied', async () => {
    const asset = await brandAsset(`Project logo ${randomUUID().slice(0, 4)}`);
    await w.admin.client.rpc('reference_brand_asset', { p_asset_id: asset.id, p_project_id: w.projA1.id }).throwOnError();
    await service.from('projects').update({ agreed_completion_date: '2026-12-24' }).eq('id', w.projA1.id).throwOnError();
    expect((await w.managerA.client.rpc('repeat_project', { p_project_id: w.projA1.id, p_title: 'x' })).error?.message).toBe('not_authorised');
    const r = await w.admin.client.rpc('repeat_project', { p_project_id: w.projA1.id, p_title: 'Alpha brochure 2027' });
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ title: 'Alpha brochure 2027', status: 'new_request', repeat_of_project_id: w.projA1.id, agreed_completion_date: null, organisation_id: w.orgA.id });
    const p = r.data as { id: string };
    expect((await service.from('project_memberships').select('user_id').eq('project_id', p.id)).data).toEqual([]);
    expect((await service.from('proof_packages').select('id').eq('project_id', p.id)).data).toEqual([]);
    expect((await service.from('project_brand_asset_references').select('asset_version_id').eq('project_id', p.id)).data).toEqual([{ asset_version_id: asset.current_version_id }]);
  });
});
