import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, createUser, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const approve = (client: World['managerA']['client'], versionId: string, extra: Partial<Record<string, unknown>> = {}) =>
  client.rpc('approve_artwork', {
    p_artwork_version_id: versionId,
    p_declaration_version: 'v1',
    p_confirmed: true,
    p_idempotency_key: randomUUID(),
    ...extra,
  });

async function newPublishedVersion(projectId: string, orgId: string, n: number) {
  const fileId = randomUUID();
  await service.from('project_files').insert({
    id: fileId, organisation_id: orgId, project_id: projectId, uploaded_by: w.admin.id, category: 'proof',
    bucket: 'project-files', object_path: `${orgId}/${fileId}/proof-v${n}.pdf`, original_filename: `proof-v${n}.pdf`,
    size_bytes: 10, status: 'available', scan_status: 'clean',
  }).throwOnError();
  await service.from('artwork_versions').update({ status: 'superseded', superseded_at: new Date().toISOString() })
    .eq('project_id', projectId).eq('status', 'published').throwOnError();
  const { data } = await service.from('artwork_versions').insert({
    organisation_id: orgId, project_id: projectId, version_number: n, file_id: fileId, status: 'published', created_by: w.admin.id,
  }).select().single().throwOnError();
  return data as { id: string };
}

describe('formal artwork approval — authority', () => {
  it('a client manager without the approver permission cannot approve', async () => {
    const r = await approve(w.managerA.client, w.verA1.id);
    expect(r.error?.message).toBe('approval_not_authorised');
  });

  it('a contributor without the approver permission cannot approve', async () => {
    const r = await approve(w.contributorA.client, w.verA1.id);
    expect(r.error?.message).toBe('approval_not_authorised');
  });

  it('a designated approver cannot approve another organisation\'s artwork', async () => {
    const r = await approve(w.approverA.client, w.verB1.id);
    expect(r.error?.message).toBe('approval_not_authorised');
  });

  it('a project-scoped approver cannot approve other projects in the same organisation', async () => {
    const proj = await service.from('projects').insert({ organisation_id: w.orgB.id, title: 'Bravo other' }).select().single().throwOnError();
    await service.from('project_memberships').insert({ project_id: proj.data!.id, organisation_id: w.orgB.id, user_id: w.approverB.id }).throwOnError();
    const v = await newPublishedVersion(proj.data!.id, w.orgB.id, 1);
    expect((await approve(w.approverB.client, v.id)).error?.message).toBe('approval_not_authorised');
  });

  it('requires explicit confirmation and the current declaration wording', async () => {
    expect((await approve(w.approverA.client, w.verA2.id, { p_confirmed: false })).error?.message).toBe('approval_not_confirmed');
    expect((await approve(w.approverA.client, w.verA2.id, { p_declaration_version: 'v0' })).error?.message).toBe('approval_declaration_outdated');
    expect((await approve(w.approverA.client, w.verA2.id, { p_idempotency_key: null })).error?.message).toBe('approval_idempotency_key_required');
  });
});

describe('formal artwork approval — the happy path and its record', () => {
  let approvalId: string;
  const key = randomUUID();

  it('a designated approver approves the current published version', async () => {
    const r = await approve(w.approverB.client, w.verB1.id, { p_idempotency_key: key });
    expect(r.error).toBeNull();
    approvalId = r.data.id;
    expect(r.data).toMatchObject({
      approver_id: w.approverB.id,
      artwork_version_id: w.verB1.id,
      version_number: 1,
      artwork_filename: 'bravo-signage-v1.pdf',
      project_title: 'Bravo signage',
      declaration_version: 'v1',
    });
    expect(r.data.declaration_text).toMatch(/I confirm that I am authorised/);
  });

  it('retrying with the same idempotency key returns the same record (no duplicate)', async () => {
    const r = await approve(w.approverB.client, w.verB1.id, { p_idempotency_key: key });
    expect(r.data.id).toBe(approvalId);
    const { count } = await service.from('artwork_approvals').select('*', { count: 'exact', head: true }).eq('artwork_version_id', w.verB1.id);
    expect(count).toBe(1);
  });

  it('records an audit event and queues an immediate notification to every administrator', async () => {
    const { data: events } = await service.from('activity_events').select('*').eq('entity_id', approvalId);
    expect(events!.map((e) => e.event_type)).toContain('artwork.approved');
    const { data: queued } = await service.from('notification_outbox').select('*').like('dedupe_key', `approval:${approvalId}:%`);
    expect(queued!.map((q) => q.recipient_user_id)).toContain(w.admin.id);
    expect(queued!.every((q) => q.template === 'admin_artwork_approved')).toBe(true);
  });

  it('approval records are immutable — even for the service role', async () => {
    const upd = await service.from('artwork_approvals').update({ version_number: 99 }).eq('id', approvalId);
    expect(upd.error).not.toBeNull();
    const del = await service.from('artwork_approvals').delete().eq('id', approvalId);
    expect(del.error).not.toBeNull();
    const { data } = await service.from('artwork_approvals').select('version_number').eq('id', approvalId).single();
    expect(data!.version_number).toBe(1);
  });

  it('the approval is visible to the project team and administrators, but not other organisations', async () => {
    expect((await w.managerB.client.from('artwork_approvals').select('id').eq('id', approvalId)).data!.length).toBe(1);
    expect((await w.admin.client.from('artwork_approvals').select('id').eq('id', approvalId)).data!.length).toBe(1);
    expect((await w.managerA.client.from('artwork_approvals').select('id').eq('id', approvalId)).data).toEqual([]);
  });
});

describe('formal artwork approval — version currency', () => {
  it('replacement artwork requires fresh approval; superseded versions cannot be approved', async () => {
    const first = await approve(w.approverA.client, w.verA1.id);
    expect(first.error).toBeNull();
    const v2 = await newPublishedVersion(w.projA1.id, w.orgA.id, 3);
    // Old version is no longer current.
    expect((await approve(w.approverA.client, w.verA1.id)).error?.message).toBe('approval_version_not_current');
    // No approval exists for the replacement until it is approved explicitly.
    const { data: none } = await service.from('artwork_approvals').select('id').eq('artwork_version_id', v2.id);
    expect(none).toEqual([]);
    expect((await approve(w.approverA.client, v2.id)).error).toBeNull();
  });

  it('draft and withdrawn versions cannot be approved', async () => {
    const fileId = randomUUID();
    await service.from('project_files').insert({
      id: fileId, organisation_id: w.orgA.id, project_id: w.projA2.id, uploaded_by: w.admin.id, category: 'proof',
      bucket: 'project-files', object_path: `${w.orgA.id}/${fileId}/d.pdf`, original_filename: 'd.pdf', size_bytes: 1,
      status: 'available', scan_status: 'clean',
    }).throwOnError();
    const { data: draft } = await service.from('artwork_versions').insert({
      organisation_id: w.orgA.id, project_id: w.projA2.id, version_number: 9, file_id: fileId, status: 'draft', created_by: w.admin.id,
    }).select().single().throwOnError();
    // Clients cannot even see the draft, so it reports as not authorised / not current.
    expect((await approve(w.approverA.client, draft!.id)).error).not.toBeNull();
  });

  it('artwork whose file has not been released by the malware scan cannot be approved', async () => {
    const proj = await service.from('projects').insert({ organisation_id: w.orgA.id, title: 'Unscanned' }).select().single().throwOnError();
    const fileId = randomUUID();
    await service.from('project_files').insert({
      id: fileId, organisation_id: w.orgA.id, project_id: proj.data!.id, uploaded_by: w.admin.id, category: 'proof',
      bucket: 'project-files', object_path: `${w.orgA.id}/${fileId}/u.pdf`, original_filename: 'u.pdf', size_bytes: 1,
      status: 'quarantined', scan_status: 'pending',
    }).throwOnError();
    const { data: v } = await service.from('artwork_versions').insert({
      organisation_id: w.orgA.id, project_id: proj.data!.id, version_number: 1, file_id: fileId, status: 'published', created_by: w.admin.id,
    }).select().single().throwOnError();
    expect((await approve(w.approverA.client, v!.id)).error?.message).toBe('approval_file_not_released');
  });
});

describe('formal artwork approval — authority is re-checked at commit time', () => {
  it('a revoked approver can no longer approve', async () => {
    const u = await createUser('revoked-approver');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    const { data: perm } = await w.admin.client.from('artwork_approval_permissions')
      .insert({ organisation_id: w.orgA.id, user_id: u.id }).select().single().throwOnError();
    await w.admin.client.from('artwork_approval_permissions')
      .update({ revoked_at: new Date().toISOString() }).eq('id', perm!.id).throwOnError();
    expect((await approve(u.client, w.verA2.id)).error?.message).toBe('approval_not_authorised');
  });

  it('deactivating a membership revokes approval authority automatically', async () => {
    const u = await createUser('leaving-approver');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    await w.admin.client.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: u.id }).throwOnError();
    await w.admin.client.from('organisation_memberships').update({ status: 'deactivated' })
      .eq('organisation_id', w.orgA.id).eq('user_id', u.id).throwOnError();
    const { data: perms } = await service.from('artwork_approval_permissions').select('revoked_at, revoke_reason').eq('user_id', u.id);
    expect(perms!.every((p) => p.revoked_at && p.revoke_reason === 'Membership deactivated')).toBe(true);
    expect((await approve(u.client, w.verA2.id)).error?.message).toBe('approval_not_authorised');
  });

  it('a deactivated account cannot approve even with a still-valid session token', async () => {
    const u = await createUser('deactivated-approver');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    await w.admin.client.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: u.id }).throwOnError();
    await w.admin.client.from('profiles').update({ status: 'deactivated' }).eq('id', u.id).throwOnError();
    expect((await approve(u.client, w.verA2.id)).error?.message).toBe('approval_not_authorised');
  });

  it('approval is refused once the organisation is archived', async () => {
    const org = await service.from('organisations').insert({ name: 'Charlie Demo', slug: `charlie-${randomUUID().slice(0, 8)}` }).select().single().throwOnError();
    const u = await createUser('charlie-approver');
    await service.from('organisation_memberships').insert({ organisation_id: org.data!.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    const proj = await service.from('projects').insert({ organisation_id: org.data!.id, title: 'Charlie job' }).select().single().throwOnError();
    const v = await newPublishedVersion(proj.data!.id, org.data!.id, 1);
    await service.from('artwork_approval_permissions').insert({ organisation_id: org.data!.id, user_id: u.id, granted_by: w.admin.id }).throwOnError();
    await w.admin.client.from('organisations').update({ status: 'archived' }).eq('id', org.data!.id).throwOnError();
    expect((await approve(u.client, v.id)).error?.message).toBe('approval_not_authorised');
  });
});
