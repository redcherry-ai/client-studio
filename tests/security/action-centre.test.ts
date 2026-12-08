/**
 * Enhancement E4a — Action Centre. Items come from live records; "seen"
 * markers are per administrator and never complete anything. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, createUser, service, type World } from './fixtures';
import { loadAdminActions } from '../../src/lib/action-centre';

let w: World;
let admin2: Awaited<ReturnType<typeof createUser>>;
const items = async (c = w.admin) => loadAdminActions(c.client as never, c.id);

beforeAll(async () => {
  w = await buildWorld();
  admin2 = await createUser('rc-admin-2', { admin: true });
}, 60_000);

describe('Action Centre', () => {
  it('feedback appears as new, stays after being seen, is new again when the client adds more, and leaves only when resolved', async () => {
    const fb = (await w.managerA.client.rpc('submit_artwork_feedback', {
      p_version_id: w.verA1.id, p_kind: 'comment', p_body: 'Action centre check', p_items: [], p_files: [], p_idempotency_key: randomUUID(),
    })).data as { id: string };
    const key = `feedback:${fb.id}`;
    let it = (await items()).find((i) => i.key === key)!;
    expect(it).toMatchObject({ category: 'feedback', isNew: true, clientId: w.orgA.id });
    expect(it.href).toBe(`/admin/projects/${w.projA1.id}/proofs/${w.pkgA1.id}#feedback`);

    await w.admin.client.rpc('mark_actions_seen', { p_keys: [key] }).throwOnError();
    it = (await items()).find((i) => i.key === key)!;
    expect(it.isNew).toBe(false);                                          // seen ≠ done: still listed
    expect((await items({ ...w.admin, client: admin2.client, id: admin2.id } as never)).find((i) => i.key === key)!.isNew).toBe(true); // per administrator

    await new Promise((r) => setTimeout(r, 20));
    await w.managerA.client.rpc('add_feedback_amendment', { p_feedback_id: fb.id, p_body: 'One more thing' }).throwOnError();
    expect((await items()).find((i) => i.key === key)!.isNew).toBe(true);

    await w.admin.client.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'resolved' }).throwOnError();
    expect((await items()).find((i) => i.key === key)).toBeUndefined();     // resolved in the business record → gone
  });

  it('counts come from the records: every open feedback, request and changes-requested proof is listed once', async () => {
    const list = await items();
    const open = (await service.from('artwork_feedback').select('id').in('status', ['submitted', 'acknowledged', 'in_progress'])).data!;
    expect(list.filter((i) => i.category === 'feedback').map((i) => i.key).sort()).toEqual(open.map((f) => `feedback:${f.id}`).sort());
    const req = (await service.from('job_requests').select('id').in('status', ['submitted', 'under_review'])).data!;
    expect(list.filter((i) => i.category === 'requests').length).toBe(req.length);
    const changes = (await service.from('proof_packages').select('id').eq('status', 'changes_requested')).data!;
    expect(list.filter((i) => i.category === 'changes').length).toBe(changes.length);
    expect(new Set(list.map((i) => i.key)).size).toBe(list.length);
  });

  it('only administrators can mark items, and each sees only their own markers', async () => {
    for (const c of [w.managerA.client, w.contributorA.client, w.managerB.client]) {
      expect((await c.rpc('mark_actions_seen', { p_keys: ['feedback:abc'] })).error?.message).toBe('not_authorised');
      expect((await c.from('admin_action_reads').select('item_key')).data).toEqual([]);
    }
    expect((await anonClient().rpc('mark_actions_seen', { p_keys: ['feedback:abc'] })).error).not.toBeNull();
    await admin2.client.rpc('mark_actions_seen', { p_keys: ['request:admin2-only'] }).throwOnError();
    expect((await w.admin.client.from('admin_action_reads').select('item_key').eq('item_key', 'request:admin2-only')).data).toEqual([]);
    expect((await admin2.client.from('admin_action_reads').select('item_key').eq('item_key', 'request:admin2-only')).data!.length).toBe(1);
    // No direct writes, and keys are validated.
    expect((await w.admin.client.from('admin_action_reads').insert({ item_key: 'request:x' })).error).not.toBeNull();
    expect((await w.admin.client.rpc('mark_actions_seen', { p_keys: ['bad key with spaces'] })).error).not.toBeNull();
  });
});
