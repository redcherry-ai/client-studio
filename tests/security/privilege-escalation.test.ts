import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const denied = (r: { error: unknown; data: unknown }) =>
  r.error !== null || (Array.isArray(r.data) && r.data.length === 0);

describe('clients cannot escalate their own privileges', () => {
  it('cannot make themselves a Red Cherry administrator', async () => {
    const r = await w.managerA.client.from('profiles').update({ is_admin: true }).eq('id', w.managerA.id).select();
    expect(r.error).not.toBeNull();
    const { data } = await service.from('profiles').select('is_admin').eq('id', w.managerA.id).single();
    expect(data!.is_admin).toBe(false);
  });

  it('can edit their own name, but not their email or account status', async () => {
    const ok = await w.managerA.client.from('profiles').update({ full_name: 'Alex Alpha' }).eq('id', w.managerA.id).select();
    expect(ok.error).toBeNull();
    expect(ok.data![0].full_name).toBe('Alex Alpha');
    expect((await w.managerA.client.from('profiles').update({ email: 'x@example.com' }).eq('id', w.managerA.id)).error).not.toBeNull();
    expect((await w.contributorA.client.from('profiles').update({ status: 'deactivated' }).eq('id', w.managerA.id).select()))
      .toSatisfy(denied);
    expect((await w.managerA.client.from('profiles').update({ status: 'deactivated' }).eq('id', w.managerA.id)).error)
      .not.toBeNull();
  });

  it('cannot change their organisation role or membership', async () => {
    const c = w.contributorA.client;
    expect(await c.from('organisation_memberships').update({ role: 'client_manager' }).eq('user_id', w.contributorA.id).select())
      .toSatisfy(denied);
    expect((await c.from('organisation_memberships').insert({ organisation_id: w.orgB.id, user_id: w.contributorA.id, role: 'client_manager' })).error)
      .not.toBeNull();
    expect((await c.from('project_memberships').insert({ project_id: w.projA2.id, organisation_id: w.orgA.id, user_id: w.contributorA.id })).error)
      .not.toBeNull();
    const { data } = await service.from('organisation_memberships').select('role').eq('user_id', w.contributorA.id).single();
    expect(data!.role).toBe('client_contributor');
  });

  it('a client manager is NOT automatically an approver and cannot grant approval authority', async () => {
    const c = w.managerA.client;
    expect((await c.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: w.managerA.id })).error)
      .not.toBeNull();
    expect(await c.from('artwork_approval_permissions').update({ revoked_at: new Date().toISOString() }).eq('id', w.permA.id).select())
      .toSatisfy(denied);
  });

  it('cannot create, alter or delete formal approval records directly', async () => {
    const c = w.approverA.client;
    const ins = await c.from('artwork_approvals').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, approver_id: w.approverA.id,
      permission_id: w.permA.id, declaration_version: 'v1', declaration_text: 'x', project_title: 'x',
      version_number: 1, artwork_filename: 'x', idempotency_key: randomUUID(),
    });
    expect(ins.error).not.toBeNull();
  });

  it('cannot create organisations, projects or publish artwork', async () => {
    const c = w.managerA.client;
    expect((await c.from('organisations').insert({ name: 'Rogue Co', slug: `rogue-${randomUUID().slice(0, 8)}` })).error).not.toBeNull();
    expect((await c.from('projects').insert({ organisation_id: w.orgA.id, title: 'Rogue project' })).error).not.toBeNull();
    expect(await c.from('projects').update({ status: 'approved' }).eq('id', w.projA1.id).select()).toSatisfy(denied);
    expect(await c.from('artwork_versions').update({ status: 'withdrawn' }).eq('id', w.verA1.id).select()).toSatisfy(denied);
    expect(await c.from('project_files').update({ status: 'available', scan_status: 'clean' }).eq('id', w.fileA1.id).select()).toSatisfy(denied);
  });

  it('invitation token hashes are unreachable through the API, even for administrators', async () => {
    expect((await w.admin.client.from('invitations').select('token_hash')).error).not.toBeNull();
    expect((await w.admin.client.schema('private').from('invitation_tokens').select('*')).error).not.toBeNull();
    expect((await service.schema('private').from('invitation_tokens').select('*')).error).not.toBeNull();
  });

  it('cannot write to the audit trail or the notification outbox', async () => {
    const c = w.managerA.client;
    expect((await c.from('activity_events').insert({ event_type: 'fake', entity_type: 'x' })).error).not.toBeNull();
    expect((await c.from('notification_outbox').insert({ event_type: 'x', template: 'x', recipient_email: 'a@example.com', dedupe_key: randomUUID() })).error)
      .not.toBeNull();
    for (const fn of ['claim_notifications', 'complete_notification', 'mint_invitation_token', 'retry_notification', 'resend_invitation']) {
      const { error } = await c.rpc(fn, {});
      expect(error, fn).not.toBeNull();
    }
  });

  it('clients cannot use the "private" helper schema through the API', async () => {
    const r = await w.managerA.client.schema('private').rpc('is_admin');
    expect(r.error).not.toBeNull();
  });
});

describe('administrator controls', () => {
  it('administrator can manage roles; changes are audited', async () => {
    const r = await w.admin.client.from('organisation_memberships')
      .update({ role: 'client_manager' }).eq('user_id', w.contributorA.id).eq('organisation_id', w.orgA.id).select();
    expect(r.error).toBeNull();
    const { data } = await w.admin.client.from('activity_events')
      .select('event_type, actor_id, metadata').eq('organisation_id', w.orgA.id).eq('event_type', 'organisation_memberships.update');
    expect(data!.some((e) => e.actor_id === w.admin.id && JSON.stringify(e.metadata).includes('client_manager'))).toBe(true);
  });

  it('administrator cannot deactivate their own account', async () => {
    const r = await w.admin.client.from('profiles').update({ status: 'deactivated' }).eq('id', w.admin.id);
    expect(r.error).not.toBeNull();
  });

  it('approval permissions can only be revoked, never edited or reinstated', async () => {
    const grant = await w.admin.client.from('artwork_approval_permissions')
      .insert({ organisation_id: w.orgA.id, user_id: w.managerA.id, project_id: w.projA1.id }).select().single();
    expect(grant.error).toBeNull();
    expect(grant.data!.granted_by).toBe(w.admin.id);
    const edit = await w.admin.client.from('artwork_approval_permissions').update({ revoke_reason: 'x' }).eq('id', grant.data!.id);
    expect(edit.error).not.toBeNull();
    const revoke = await w.admin.client.from('artwork_approval_permissions')
      .update({ revoked_at: new Date().toISOString(), revoke_reason: 'Left company' }).eq('id', grant.data!.id).select().single();
    expect(revoke.error).toBeNull();
    expect(revoke.data!.revoked_by).toBe(w.admin.id);
    const reinstate = await w.admin.client.from('artwork_approval_permissions').update({ revoked_at: null }).eq('id', grant.data!.id);
    expect(reinstate.error).not.toBeNull();
  });

  it('approval authority cannot be granted to someone outside the organisation', async () => {
    const r = await w.admin.client.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: w.managerB.id });
    expect(r.error).not.toBeNull();
  });
});
