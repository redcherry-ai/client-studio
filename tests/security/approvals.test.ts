import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, createUser, directVersion, proofPackage, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const approve = (client: World['managerA']['client'], versionId: string, extra: Partial<Record<string, unknown>> = {}) =>
  client.rpc('approve_artwork', {
    p_artwork_version_id: versionId,
    p_declaration_version: 'client-v2',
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
  let { data: pkg } = await service.from('proof_packages').select('id').eq('project_id', projectId).limit(1).maybeSingle();
  if (!pkg) pkg = await proofPackage(orgId, projectId, w.admin.id);
  return directVersion({ org: orgId, project: projectId, pkg: pkg.id, files: [fileId], n, publish: true, by: w.admin.id });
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
      declaration_version: 'client-v2',
      approval_type: 'client',
      approver_role: 'designated_client_approver',
    });
    expect(r.data.declaration_text).toMatch(/approve this specific version for the agreed next stage of production or delivery/);
    const { data: files } = await service.from('artwork_approval_files').select('file_id, original_filename, sha256').eq('approval_id', r.data.id);
    expect(files).toEqual([{ file_id: w.fileB1.id, original_filename: 'bravo-signage-v1.pdf', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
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
    const draft = await directVersion({ org: w.orgA.id, project: w.projA2.id, pkg: w.pkgA2.id, files: [fileId], by: w.admin.id });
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
    const pkg = await proofPackage(w.orgA.id, proj.data!.id, w.admin.id);
    const v = await directVersion({ org: w.orgA.id, project: proj.data!.id, pkg: pkg.id, files: [fileId], n: 1, publish: true, by: w.admin.id });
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

describe('approvals received outside the portal, recorded by Red Cherry (decision 1 Dec 2026)', () => {
  const record = (client: World['admin']['client'], versionId: string, extra: Partial<Record<string, unknown>> = {}) =>
    client.rpc('record_artwork_approval', {
      p_artwork_version_id: versionId,
      p_channel: 'phone',
      p_client_contact_name: 'Jo Bloggs (Marketing Manager)',
      p_received_at: new Date(Date.now() - 1000).toISOString(),
      p_evidence_notes: 'Phoned at 2pm, approved v1 as is.',
      p_idempotency_key: randomUUID(),
      ...extra,
    });

  it('an administrator records how, from whom and when the approval came in', async () => {
    const r = await record(w.admin.client, w.verA2.id);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({
      channel: 'phone', recorded_by: w.admin.id, approver_id: null, permission_id: null,
      client_contact_name: 'Jo Bloggs (Marketing Manager)', declaration_version: 'recorded-v1', version_number: 1,
    });
    // Decision B: approving artwork does not change the project status.
    const { data: proj } = await service.from('projects').select('status').eq('id', w.projA2.id).single();
    expect(proj!.status).not.toBe('approved');
    const { data: ev } = await service.from('activity_events').select('event_type, client_visible').eq('entity_id', r.data.id);
    expect(ev).toEqual([{ event_type: 'artwork.approval_recorded', client_visible: true }]);
    // Clients on the project can see it was recorded and by which channel.
    const seen = await w.managerA.client.from('artwork_approvals').select('channel, client_contact_name').eq('id', r.data.id).single();
    expect(seen.data).toEqual({ channel: 'phone', client_contact_name: 'Jo Bloggs (Marketing Manager)' });
    // Immutable like every approval.
    expect((await service.from('artwork_approvals').update({ channel: 'email' }).eq('id', r.data.id)).error).not.toBeNull();
    // Recording again for the same version returns the original record.
    const again = await record(w.admin.client, w.verA2.id);
    expect(again.data.id).toBe(r.data.id);
  });

  it('channel, client contact and a past received date are mandatory', async () => {
    const v = await newPublishedVersion(w.projB1.id, w.orgB.id, 7);
    expect((await record(w.admin.client, v.id, { p_channel: 'portal' })).error?.message).toBe('approval_channel_required');
    expect((await record(w.admin.client, v.id, { p_client_contact_name: ' ' })).error?.message).toBe('approval_contact_required');
    expect((await record(w.admin.client, v.id, { p_received_at: new Date(Date.now() + 86400_000).toISOString() })).error?.message)
      .toBe('approval_received_at_invalid');
    expect((await record(w.admin.client, v.id, { p_client_contact_user_id: w.managerA.id })).error?.message)
      .toBe('approval_contact_not_in_organisation');
  });

  it('only administrators can record an off-portal approval — not clients, not even designated approvers', async () => {
    for (const u of [w.managerA, w.approverA, w.contributorA]) {
      expect((await record(u.client, w.verA1.id)).error?.message, u.email).toBe('approval_not_authorised');
    }
  });

  it('administrators still cannot use the client portal approval path', async () => {
    const v = await newPublishedVersion(w.projB1.id, w.orgB.id, 8);
    expect((await approve(w.admin.client, v.id)).error?.message).toBe('approval_not_authorised');
  });

  it('a recorded approval cannot be dressed up as a portal approval', async () => {
    const r = await service.from('artwork_approvals').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, channel: 'portal', approval_type: 'client',
      approver_role: 'designated_client_approver', recorded_by: w.admin.id, client_contact_name: 'X', received_at: new Date().toISOString(),
      declaration_version: 'v1', declaration_text: 'x', project_title: 'x', version_number: 1, artwork_filename: 'x',
      idempotency_key: randomUUID(),
    });
    expect(r.error?.code).toBe('23514');
  });
});
