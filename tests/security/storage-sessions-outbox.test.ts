import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, createUser, service, signIn, totp, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

async function registerUpload(client: World['managerA']['client'], _orgId: string, projectId: string, name = 'brief.pdf') {
  // Stage 2: file records are created only through the validated slot function.
  const { data, error } = await client.rpc('create_upload_slot', {
    p_category: 'source', p_filename: name, p_size_bytes: 12, p_project_id: projectId,
  });
  const s = (data?.[0] ?? {}) as { file_id?: string; object_path?: string };
  return { id: s.file_id as string, object_path: s.object_path as string, error };
}

const pdf = () => new Blob(['%PDF-1.4 demo'], { type: 'application/pdf' });

describe('private storage', () => {
  // Free plan: 50 MB per file (decision 1 Dec 2026). Raised to 100 MB on Pro via
  // scripts/set-upload-limit.mjs; the database ceiling is always 100 MB.
  it('buckets are private with the configured per-file limit (50 MB on the Free plan)', async () => {
    const { data } = await service.storage.listBuckets();
    for (const id of ['quarantine', 'project-files']) {
      const b = data!.find((x) => x.id === id)!;
      expect(b.public).toBe(false);
      expect(b.file_size_limit).toBe(52_428_800);
    }
  });

  it('a client can upload only into a quarantine slot they registered', async () => {
    const slot = await registerUpload(w.contributorA.client, w.orgA.id, w.projA1.id);
    expect(slot.error).toBeNull();
    const ok = await w.contributorA.client.storage.from('quarantine').upload(slot.object_path, pdf());
    expect(ok.error).toBeNull();

    // Same org, unregistered path:
    const rogue = await w.contributorA.client.storage.from('quarantine').upload(`${w.orgA.id}/${randomUUID()}/x.pdf`, pdf());
    expect(rogue.error).not.toBeNull();
    // Someone else's registered slot:
    const other = await registerUpload(w.managerA.client, w.orgA.id, w.projA1.id, 'mgr.pdf');
    expect((await w.contributorA.client.storage.from('quarantine').upload(other.object_path, pdf())).error).not.toBeNull();
    // Overwriting an existing object (upsert) is refused:
    expect((await w.contributorA.client.storage.from('quarantine').upload(slot.object_path, pdf(), { upsert: true })).error).not.toBeNull();
  });

  it('a contributor cannot register uploads against an unassigned project or another organisation', async () => {
    expect((await registerUpload(w.contributorA.client, w.orgA.id, w.projA2.id)).error).not.toBeNull();
    expect((await registerUpload(w.contributorA.client, w.orgB.id, w.projB1.id)).error).not.toBeNull();
    // Path must belong to the declared organisation:
    const id = randomUUID();
    const r = await w.contributorA.client.from('project_files').insert({
      id, organisation_id: w.orgA.id, project_id: w.projA1.id, category: 'source', bucket: 'quarantine',
      object_path: `${w.orgB.id}/${id}/x.pdf`, original_filename: 'x.pdf', size_bytes: 1,
    });
    expect(r.error).not.toBeNull();
  });

  it('clients cannot upload into the released bucket or register files as already clean', async () => {
    const path = `${w.orgA.id}/${randomUUID()}/fake-proof.pdf`;
    expect((await w.managerA.client.storage.from('project-files').upload(path, pdf())).error).not.toBeNull();
    const id = randomUUID();
    const r = await w.managerA.client.from('project_files').insert({
      id, organisation_id: w.orgA.id, project_id: w.projA1.id, category: 'proof', bucket: 'project-files',
      object_path: `${w.orgA.id}/${id}/p.pdf`, original_filename: 'p.pdf', size_bytes: 1, status: 'available', scan_status: 'clean',
    });
    expect(r.error).not.toBeNull();
  });

  it('clients and anonymous users cannot read or list storage objects directly', async () => {
    const path = `${w.orgA.id}/${w.fileA1.id}/alpha-brochure-v1.pdf`;
    await service.storage.from('project-files').upload(path, pdf(), { upsert: true });
    for (const c of [w.managerA.client, w.managerB.client, anonClient()]) {
      expect((await c.storage.from('project-files').download(path)).error).not.toBeNull();
      const list = await c.storage.from('project-files').list(w.orgA.id);
      expect(list.data ?? []).toEqual([]);
      expect((await c.storage.from('project-files').createSignedUrl(path, 60)).error).not.toBeNull();
    }
  });

  it('files larger than the bucket limit are rejected by the storage layer', async () => {
    const slot = await registerUpload(w.managerA.client, w.orgA.id, w.projA1.id, 'huge.zip');
    const huge = new Blob([new Uint8Array(52_428_800 + 1)]);
    const r = await w.managerA.client.storage.from('quarantine').upload(slot.object_path, huge);
    expect(r.error).not.toBeNull();
    expect(String((r.error as { statusCode?: string }).statusCode ?? r.error!.message)).toMatch(/413|exceed|size/i);
  }, 120_000);

  it('oversize files are refused at registration and by the database ceiling', async () => {
    const slot = await w.managerA.client.rpc('create_upload_slot', {
      p_category: 'source', p_filename: 'big.zip', p_size_bytes: 52_428_801, p_project_id: w.projA1.id,
    });
    expect(slot.error?.message).toBe('upload_too_large');
    const id = randomUUID();
    const r = await service.from('project_files').insert({
      id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'source', bucket: 'quarantine',
      object_path: `${w.orgA.id}/${id}/big.zip`, original_filename: 'big.zip', size_bytes: 104_857_601,
    });
    expect(r.error?.code).toBe('23514');
  });
});

describe('session controls', () => {
  it('a deactivated user loses all data access immediately, even with an unexpired session', async () => {
    const u = await createUser('to-deactivate');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    expect((await u.client.from('projects').select('id')).data!.length).toBeGreaterThan(0);
    await w.admin.client.from('profiles').update({ status: 'deactivated' }).eq('id', u.id).throwOnError();
    for (const t of ['projects', 'project_files', 'artwork_versions', 'organisations', 'project_messages']) {
      expect((await u.client.from(t).select('id')).data, t).toEqual([]);
    }
  });

  it('once MFA is enrolled, an aal1 session sees nothing until the second factor is verified', async () => {
    const u = await createUser('mfa-user');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();

    const { data: enrol, error } = await u.client.auth.mfa.enroll({ factorType: 'totp' });
    expect(error).toBeNull();
    const v = await u.client.auth.mfa.challengeAndVerify({ factorId: enrol!.id, code: totp(enrol!.totp.secret) });
    expect(v.error).toBeNull();

    const fresh = await signIn(u.email); // password only => aal1
    expect((await fresh.from('projects').select('id')).data).toEqual([]);

    const step = await fresh.auth.mfa.challengeAndVerify({ factorId: enrol!.id, code: totp(enrol!.totp.secret) });
    expect(step.error).toBeNull();
    expect((await fresh.from('projects').select('id')).data!.length).toBeGreaterThan(0);
  });
});

describe('notification outbox', () => {
  it('duplicate events are de-duplicated by key', async () => {
    const inv = await w.admin.client.from('invitations')
      .insert({ organisation_id: w.orgA.id, email: `outbox.${randomUUID().slice(0, 6)}@example.com`, role: 'client_manager' })
      .select().single().throwOnError();
    // Resending before the first email has gone out re-uses the same key => no duplicate email.
    await w.admin.client.rpc('resend_invitation', { p_invitation_id: inv.data!.id }).throwOnError();
    await w.admin.client.rpc('resend_invitation', { p_invitation_id: inv.data!.id }).throwOnError();
    const { data } = await service.from('notification_outbox').select('dedupe_key').like('dedupe_key', `invitation:${inv.data!.id}:%`);
    expect(data!.map((d) => d.dedupe_key)).toEqual([`invitation:${inv.data!.id}:send:1`]);
  });

  it('failed deliveries back off, are recorded, become dead after max attempts, and are visible to admins', async () => {
    const key = `test:${randomUUID()}`;
    await service.from('notification_outbox').insert({
      event_type: 'test', template: 'test', recipient_email: 'nobody@example.com', dedupe_key: key, max_attempts: 2,
    }).throwOnError();
    const { data: row } = await service.from('notification_outbox').select('id').eq('dedupe_key', key).single();

    for (let attempt = 1; attempt <= 2; attempt++) {
      // Oldest due date => first in the queue, however many other test emails are pending.
      await service.from('notification_outbox').update({ next_attempt_at: '2000-01-01T00:00:00Z' }).eq('id', row!.id);
      const { data: claimed } = await service.rpc('claim_notifications', { p_worker: 'test', p_limit: 100 });
      expect((claimed as { id: string }[]).map((c) => c.id)).toContain(row!.id);
      await service.rpc('complete_notification', { p_id: row!.id, p_success: false, p_provider: 'test', p_error: `boom ${attempt}` }).throwOnError();
    }
    const { data: after } = await w.admin.client.from('notification_outbox').select('status, attempts, last_error').eq('id', row!.id).single();
    expect(after).toEqual({ status: 'dead', attempts: 2, last_error: 'boom 2' });
    const { data: deliveries } = await w.admin.client.from('notification_deliveries').select('attempt, status').eq('outbox_id', row!.id).order('attempt');
    expect(deliveries).toEqual([{ attempt: 1, status: 'failed' }, { attempt: 2, status: 'failed' }]);

    // Administrator can requeue it; clients cannot.
    expect((await w.managerA.client.rpc('retry_notification', { p_id: row!.id })).error).not.toBeNull();
    await w.admin.client.rpc('retry_notification', { p_id: row!.id }).throwOnError();
    const { data: requeued } = await service.from('notification_outbox').select('status').eq('id', row!.id).single();
    expect(requeued!.status).toBe('pending');
  });

  it('concurrent workers never claim the same notification twice', async () => {
    const keys = Array.from({ length: 10 }, () => `race:${randomUUID()}`);
    await service.from('notification_outbox').insert(keys.map((k) => ({
      event_type: 'test', template: 'test', recipient_email: 'race@example.com', dedupe_key: k,
    }))).throwOnError();
    const [a, b] = await Promise.all([
      service.rpc('claim_notifications', { p_worker: 'a', p_limit: 100 }),
      service.rpc('claim_notifications', { p_worker: 'b', p_limit: 100 }),
    ]);
    const ids = [...(a.data as { id: string }[]), ...(b.data as { id: string }[])].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Clean up so later dispatcher runs do not send to this address.
    await service.from('notification_outbox').update({ status: 'sent' }).in('dedupe_key', keys);
  });
});
