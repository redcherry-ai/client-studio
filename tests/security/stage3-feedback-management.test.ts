/**
 * Stage 3 — Milestone 4: Red Cherry manages feedback and revisions.
 * Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

async function proofFile() {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${w.orgA.id}/${id}/p.pdf`, original_filename: 'p.pdf', size_bytes: 10, status: 'available', scan_status: 'clean', sha256: 'a'.repeat(64),
  }).throwOnError();
  return id;
}
async function publishNext(pkg: string) {
  const a = w.admin.client;
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg })).data as { id: string };
  await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile() }).throwOnError();
  return (await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError()).data as { id: string };
}
async function setup(website = false) {
  const pkg = (await w.admin.client.rpc('create_proof_package', {
    p_project_id: w.projA1.id, p_title: 'Brochure', p_proof_type: website ? 'website_preview' : 'artwork',
    p_staging_origin: website ? 'https://alpha-site.example.co.nz' : undefined,
  })).data as { id: string };
  let version: { id: string };
  if (website) {
    const v = (await w.admin.client.rpc('save_draft_version', { p_package_id: pkg.id, p_preview_url: 'https://alpha-site.example.co.nz/', p_deployment_ref: 'd1' })).data as { id: string };
    version = (await w.admin.client.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError()).data as { id: string };
  } else version = await publishNext(pkg.id);
  return { pkg: pkg.id, version: version.id };
}
const feedback = async (version: string, kind = 'change_request', items: unknown[] = []) =>
  (await w.managerA.client.rpc('submit_artwork_feedback', {
    p_version_id: version, p_kind: kind as 'change_request', p_body: 'Change the headline', p_items: items as never, p_files: [], p_idempotency_key: randomUUID(),
  }).throwOnError()).data as { id: string };
const setStatus = (id: string, s: string) => w.admin.client.rpc('set_feedback_status', { p_feedback_id: id, p_status: s as 'resolved' });
const pkgStatus = async (id: string) => (await service.from('proof_packages').select('status').eq('id', id).single()).data!.status;

describe('feedback status management', () => {
  it('only Red Cherry administrators change feedback status', async () => {
    const p = await setup();
    const fb = await feedback(p.version);
    for (const c of [w.managerA.client, w.approverA.client, w.contributorA.client, w.managerB.client]) {
      expect((await c.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'resolved' })).error?.message).toBe('not_authorised');
    }
    expect((await w.managerA.client.from('artwork_feedback').update({ status: 'resolved' }).eq('id', fb.id).select()).data ?? []).toEqual([]);
    expect((await service.from('artwork_feedback').select('status').eq('id', fb.id).single()).data!.status).toBe('submitted');
  });

  it('moves through acknowledged → in progress → resolved, each change audited with who and when, visible to the client', async () => {
    const p = await setup();
    const fb = await feedback(p.version);
    for (const s of ['acknowledged', 'in_progress', 'resolved']) expect((await setStatus(fb.id, s)).error, s).toBeNull();
    const row = (await service.from('artwork_feedback').select('status, status_changed_by, status_changed_at, body').eq('id', fb.id).single()).data!;
    expect(row).toMatchObject({ status: 'resolved', status_changed_by: w.admin.id, body: 'Change the headline' });
    const { data: ev } = await w.managerA.client.from('activity_events').select('metadata, actor_id').eq('entity_id', fb.id).eq('event_type', 'feedback.status_changed').order('created_at');
    expect(ev!.map((e) => (e.metadata as { to: string }).to)).toEqual(['acknowledged', 'in_progress', 'resolved']);
    expect(ev!.every((e) => e.actor_id === w.admin.id)).toBe(true);
    expect((await w.managerB.client.from('activity_events').select('id').eq('entity_id', fb.id)).data).toEqual([]);
    // Status changes do not email the client.
    expect((await service.from('notification_outbox').select('id').like('payload->>feedback_id', fb.id)).data ?? []).toEqual([]);
  });

  it('refuses invalid transitions; superseded is final and set only by a new version', async () => {
    const p = await setup();
    const fb = await feedback(p.version);
    expect((await setStatus(fb.id, 'superseded')).error?.message).toBe('invalid_feedback_transition');
    expect((await setStatus(fb.id, 'resolved')).error).toBeNull();
    expect((await setStatus(fb.id, 'resolved')).error).toBeNull(); // idempotent
    expect((await setStatus(fb.id, 'submitted')).error?.message).toBe('invalid_feedback_transition');
    expect((await setStatus(fb.id, 'acknowledged')).error?.message).toBe('invalid_feedback_transition');
    await publishNext(p.pkg);
    const old = await feedback((await service.from('proof_packages').select('current_version_id').eq('id', p.pkg).single()).data!.current_version_id!);
    await publishNext(p.pkg);
    expect((await service.from('artwork_feedback').select('status').eq('id', old.id).single()).data!.status).toBe('superseded');
    expect((await setStatus(old.id, 'in_progress')).error?.message).toBe('invalid_feedback_transition');
    expect((await setStatus(fb.id, 'in_progress')).error?.message).toBe('version_superseded'); // can't reopen on a replaced version
  });

  it('resolving every change request on the current version returns the proof to "awaiting client review"; reopening sends it back', async () => {
    const p = await setup();
    const a = await feedback(p.version);
    const b = await feedback(p.version);
    await feedback(p.version, 'comment');
    expect(await pkgStatus(p.pkg)).toBe('changes_requested');
    await setStatus(a.id, 'resolved');
    expect(await pkgStatus(p.pkg)).toBe('changes_requested'); // b is still open
    await setStatus(b.id, 'resolved');
    expect(await pkgStatus(p.pkg)).toBe('awaiting_client_review');
    expect((await service.from('artwork_versions').select('review_status').eq('id', p.version).single()).data!.review_status).toBe('awaiting_review');
    await setStatus(b.id, 'in_progress');
    expect(await pkgStatus(p.pkg)).toBe('changes_requested');
  });
});

describe('revisions', () => {
  it('a new version supersedes the previous one; every earlier version, its files and its feedback stay in the history', async () => {
    const p = await setup();
    const fb = await feedback(p.version);
    await setStatus(fb.id, 'in_progress');
    const v2 = await publishNext(p.pkg);
    const { data: versions } = await w.managerA.client.from('artwork_versions').select('id, version_number, status').eq('proof_package_id', p.pkg).order('version_number');
    expect(versions!.map((v) => [v.version_number, v.status])).toEqual([[1, 'superseded'], [2, 'published']]);
    expect((await w.managerA.client.from('artwork_version_files').select('file_id').eq('artwork_version_id', p.version)).data).toHaveLength(1);
    expect((await w.managerA.client.from('artwork_feedback').select('status, body, artwork_version_id').eq('id', fb.id).single()).data)
      .toEqual({ status: 'superseded', body: 'Change the headline', artwork_version_id: p.version });
    expect(await pkgStatus(p.pkg)).toBe('awaiting_client_review');
    expect(v2.id).not.toBe(p.version);
  });
});

describe('website items', () => {
  it('items are resolved one by one; the submission follows; only admins can change them', async () => {
    const p = await setup(true);
    const fb = await feedback(p.version, 'change_request', [{ general: true, description: 'Bigger fonts' }, { general: true, description: 'New photo' }]);
    const { data: items } = await service.from('artwork_feedback_items').select('id').eq('feedback_id', fb.id).order('sort_order');
    const [i1, i2] = items!.map((i) => i.id);
    expect((await w.managerA.client.rpc('set_feedback_item_status', { p_item_id: i1, p_status: 'resolved' })).error?.message).toBe('not_authorised');

    await w.admin.client.rpc('set_feedback_item_status', { p_item_id: i1, p_status: 'in_progress' }).throwOnError();
    expect((await service.from('artwork_feedback').select('status').eq('id', fb.id).single()).data!.status).toBe('in_progress');
    await w.admin.client.rpc('set_feedback_item_status', { p_item_id: i1, p_status: 'resolved' }).throwOnError();
    expect((await service.from('artwork_feedback').select('status').eq('id', fb.id).single()).data!.status).toBe('in_progress');
    await w.admin.client.rpc('set_feedback_item_status', { p_item_id: i2, p_status: 'resolved' }).throwOnError();
    expect((await service.from('artwork_feedback').select('status').eq('id', fb.id).single()).data!.status).toBe('resolved');
    expect(await pkgStatus(p.pkg)).toBe('awaiting_client_review');
    // Resolving the whole submission resolves remaining items.
    const fb2 = await feedback(p.version, 'change_request', [{ general: true, description: 'A' }, { general: true, description: 'B' }]);
    await setStatus(fb2.id, 'resolved');
    expect((await service.from('artwork_feedback_items').select('status').eq('feedback_id', fb2.id)).data!.every((i) => i.status === 'resolved')).toBe(true);
  });
});
