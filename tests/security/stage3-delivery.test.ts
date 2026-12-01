/**
 * Stage 3 — Milestone 6: final file delivery, notifications, and email
 * failure never losing a record. Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

async function file(category: string, o: { status?: string; project?: string; org?: string; visible?: boolean } = {}) {
  const id = randomUUID();
  const org = o.org ?? w.orgA.id;
  const ok = (o.status ?? 'available') === 'available';
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: o.project ?? w.projA1.id, uploaded_by: w.admin.id, category,
    bucket: ok ? 'project-files' : 'quarantine', object_path: `${org}/${id}/f.pdf`, original_filename: `${category}-${id.slice(0, 4)}.pdf`,
    size_bytes: 10, status: o.status ?? 'available', scan_status: ok ? 'clean' : 'pending', sha256: ok ? 'c'.repeat(64) : null, client_visible: o.visible ?? false,
  }).throwOnError();
  return id;
}
async function proof(approve: boolean) {
  const a = w.admin.client;
  const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Poster' })).data as { id: string };
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg.id })).data as { id: string };
  await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await file('proof') }).throwOnError();
  await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
  let approvalId: string | null = null;
  if (approve) {
    approvalId = ((await w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: v.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() }).throwOnError()).data as { id: string }).id;
  }
  return { pkg: pkg.id, version: v.id, approvalId };
}
const send = (pkg: string, files: string[], key = randomUUID(), c = w.admin.client) =>
  c.rpc('publish_final_files', { p_package_id: pkg, p_file_ids: files, p_note: 'Print-ready PDF and web PNG', p_idempotency_key: key });

describe('final file delivery', () => {
  it('only after approval; only administrators; only this project’s scanned deliverables, each sent once', async () => {
    const notYet = await proof(false);
    expect((await send(notYet.pkg, [await file('deliverable')])).error?.message).toBe('proof_not_approved');
    const p = await proof(true);
    const good = await file('deliverable');
    for (const c of [w.managerA.client, w.approverA.client, anonClient()]) expect((await send(p.pkg, [good], randomUUID(), c)).error).not.toBeNull();
    for (const bad of [
      await file('working_file'), await file('proof'), await file('deliverable', { status: 'quarantined' }),
      await file('deliverable', { project: w.projA2.id }), w.fileB1.id,
    ]) expect((await send(p.pkg, [good, bad])).error?.message).toBe('invalid_final_file');
    expect((await send(p.pkg, [])).error?.message).toBe('no_files_selected');
    expect((await service.from('package_final_files').select('file_id').eq('proof_package_id', p.pkg)).data).toEqual([]);
    expect((await service.from('project_files').select('client_visible').eq('id', good).single()).data!.client_visible).toBe(false);

    expect((await send(p.pkg, [good])).data).toBe(1);
    expect((await send(p.pkg, [good])).error?.message).toBe('invalid_final_file'); // already sent
  });

  it('a batch is shared with the project team in one email; retries send nothing more; other organisations see nothing', async () => {
    const p = await proof(true);
    const files = [await file('deliverable'), await file('deliverable')];
    const key = randomUUID();
    const [a, b] = await Promise.all([send(p.pkg, files, key), send(p.pkg, files, key)]);
    expect(a.error ?? b.error).toBeNull();
    expect([a.data, b.data]).toEqual([2, 2]);
    expect((await w.contributorA.client.from('package_final_files').select('file_id').eq('proof_package_id', p.pkg)).data).toHaveLength(2);
    expect((await w.contributorA.client.from('project_files').select('id').in('id', files)).data).toHaveLength(2);
    expect((await w.managerB.client.from('package_final_files').select('file_id').eq('proof_package_id', p.pkg)).data).toEqual([]);
    expect((await w.managerB.client.from('project_files').select('id').in('id', files)).data).toEqual([]);
    const { data: mail } = await service.from('notification_outbox').select('template, recipient_email').like('dedupe_key', `final:${key}%`);
    expect(mail!.map((m) => m.recipient_email).sort()).toEqual([w.managerA.email, w.contributorA.email, w.approverA.email].sort());
    expect(mail!.every((m) => m.template === 'client_final_files_ready')).toBe(true);
    // No separate "new file available" email per file.
    expect((await service.from('notification_outbox').select('id').in('dedupe_key', files.map((f) => `docs:${f}`))).data).toEqual([]);
    expect((await service.from('package_final_files').delete().eq('proof_package_id', p.pkg)).error).not.toBeNull();
  });
});

describe('notifications (brief §19)', () => {
  it('each Stage 3 event queues the right email for the right people', async () => {
    const p = await proof(false);
    const rows = async (prefix: string) => (await service.from('notification_outbox').select('template, recipient_email').like('dedupe_key', `${prefix}%`)).data!;
    expect((await rows(`proof.published:${p.version}`)).map((r) => r.template)).toContain('client_proof_ready');
    const fb = (await w.managerA.client.rpc('submit_artwork_feedback', {
      p_version_id: p.version, p_kind: 'change_request', p_body: 'Bigger logo', p_items: [], p_files: [], p_idempotency_key: randomUUID(),
    })).data as { id: string };
    const fbMail = await rows(`feedback:${fb.id}`);
    expect(fbMail.map((r) => r.recipient_email)).toContain(w.admin.email); // every active administrator
    expect(fbMail.every((r) => r.template === 'admin_changes_requested')).toBe(true);
    expect(fbMail.map((r) => r.recipient_email)).not.toContain(w.managerA.email);
    await w.admin.client.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'resolved' }).throwOnError();
    const ap = (await w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: p.version, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() })).data as { id: string };
    const apMail = await rows(`approval:${ap.id}`);
    expect(apMail.map((r) => r.recipient_email)).toContain(w.admin.email);
    expect(apMail.every((r) => r.template === 'admin_artwork_approved')).toBe(true);
    expect((await rows(`approved:${ap.id}`)).every((r) => r.template === 'client_approval_confirmed')).toBe(true);
    // No email to another organisation, ever.
    const all = (await service.from('notification_outbox').select('recipient_email').eq('project_id', w.projA1.id)).data!;
    expect(all.map((r) => r.recipient_email)).not.toContain(w.managerB.email);
  });
});

describe('email failure never loses the record', () => {
  it('when every delivery attempt fails, the approval and feedback stand, the failure is visible, and a retry is possible', async () => {
    const p = await proof(true);
    const { data: queued } = await service.from('notification_outbox').select('id, max_attempts').or(`dedupe_key.like.approval:${p.approvalId}%,dedupe_key.like.approved:${p.approvalId}%`);
    expect(queued!.length).toBeGreaterThan(0);
    for (const q of queued!) {
      // Simulate the worker having claimed it for the last allowed attempt, then the provider failing.
      await service.from('notification_outbox').update({ status: 'processing', attempts: q.max_attempts }).eq('id', q.id).throwOnError();
      await service.rpc('complete_notification', { p_id: q.id, p_success: false, p_provider: 'smtp', p_error: 'Simulated provider outage' }).throwOnError();
    }
    const { data: after } = await service.from('notification_outbox').select('status').in('id', queued!.map((q) => q.id));
    expect(after!.every((r) => r.status === 'dead')).toBe(true);
    expect((await service.from('artwork_approvals').select('id').eq('id', p.approvalId!)).data).toHaveLength(1);
    expect((await service.from('proof_packages').select('status').eq('id', p.pkg).single()).data!.status).toBe('approved');
    expect((await w.admin.client.from('notification_outbox').select('id').eq('status', 'dead').in('id', queued!.map((q) => q.id))).data!.length).toBe(queued!.length);
    expect((await w.admin.client.rpc('retry_notification', { p_id: queued![0].id })).error).toBeNull();
    expect((await service.from('notification_outbox').select('status').eq('id', queued![0].id).single()).data!.status).toBe('pending');
  });
});

describe('settled feedback', () => {
  it('feedback on an approved version cannot be reopened', async () => {
    const a = w.admin.client;
    const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Sticker' })).data as { id: string };
    const v = (await a.rpc('save_draft_version', { p_package_id: pkg.id })).data as { id: string };
    await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await file('proof') }).throwOnError();
    await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
    const fb = (await w.managerA.client.rpc('submit_artwork_feedback', { p_version_id: v.id, p_kind: 'change_request', p_body: 'x', p_items: [], p_files: [], p_idempotency_key: randomUUID() })).data as { id: string };
    await a.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'resolved' }).throwOnError();
    await w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: v.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() }).throwOnError();
    expect((await a.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'in_progress' })).error?.message).toBe('version_approved');
    expect((await service.from('proof_packages').select('status').eq('id', pkg.id).single()).data!.status).toBe('approved');
  });
});

describe('brief §19 — remaining items', () => {
  it('an internal approval is recorded and notifies Red Cherry administrators (not the client)', async () => {
    await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id).throwOnError();
    const p = await proof(false);
    const r = await w.admin.client.rpc('approve_internally', { p_artwork_version_id: p.version, p_declaration_version: 'internal-v1', p_confirmed: true, p_idempotency_key: randomUUID() });
    expect(r.error).toBeNull();
    const { data: mail } = await service.from('notification_outbox').select('template, recipient_email, payload').like('dedupe_key', `internal-approval:${r.data.id}%`);
    expect(mail!.map((m) => m.recipient_email)).toContain(w.admin.email);
    expect(mail!.every((m) => m.template === 'admin_internal_approval')).toBe(true);
    expect(mail!.map((m) => m.recipient_email)).not.toContain(w.managerA.email);
    expect(mail![0].payload).toMatchObject({ approval_type: 'internal', completes: false });
  });

  it('retrying notifications never duplicates an approval', async () => {
    const p = await proof(true);
    const { data: rows } = await service.from('notification_outbox').select('id').like('dedupe_key', `approval:${p.approvalId}%`);
    for (const row of rows!) {
      await service.from('notification_outbox').update({ status: 'failed' }).eq('id', row.id).throwOnError();
      await w.admin.client.rpc('retry_notification', { p_id: row.id }).throwOnError();
    }
    const { count } = await service.from('artwork_approvals').select('*', { count: 'exact', head: true }).eq('artwork_version_id', p.version);
    expect(count).toBe(1);
  });

  it('files of an unpublished draft are invisible to clients', async () => {
    const a = w.admin.client;
    const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Draft only' })).data as { id: string };
    const v = (await a.rpc('save_draft_version', { p_package_id: pkg.id })).data as { id: string };
    const f = await file('proof');
    await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: f }).throwOnError();
    for (const c of [w.managerA.client, w.approverA.client, w.contributorA.client]) {
      expect((await c.from('project_files').select('id').eq('id', f)).data).toEqual([]);
      expect((await c.from('artwork_version_files').select('file_id').eq('artwork_version_id', v.id)).data).toEqual([]);
    }
  });
});
