import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  PASSWORD, RUN, anonClient, buildWorld, createUser, mintInvitationToken, service, signIn, type World,
} from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

async function invite(email: string, role = 'client_contributor', org = w.orgA.id) {
  const r = await w.admin.client.from('invitations').insert({ organisation_id: org, email, role }).select().single();
  if (r.error) throw r.error;
  return r.data as { id: string; invited_by: string; expires_at: string };
}

/** Simulates the server action that creates an account for a valid invitation. */
async function registerInvitee(email: string) {
  const { error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  return signIn(email);
}

describe('invitation-only registration', () => {
  it('only administrators can issue invitations', async () => {
    const r = await w.managerA.client.from('invitations').insert({ organisation_id: w.orgA.id, email: `x.${RUN}@example.com`, role: 'client_manager' });
    expect(r.error).not.toBeNull();
  });

  it('issuing an invitation queues an email without storing any token', async () => {
    const email = `new-hire.${RUN}@example.com`;
    const inv = await invite(email);
    expect(inv.invited_by).toBe(w.admin.id);
    const { data } = await service.from('notification_outbox').select('*').eq('dedupe_key', `invitation:${inv.id}:send:1`).single();
    expect(data!.recipient_email).toBe(email);
    expect(JSON.stringify(data!.payload)).not.toMatch(/token/i);
    const { data: row } = await service.from('invitations').select('*').eq('id', inv.id).single();
    expect(Object.keys(row!)).not.toContain('token_hash');
  });

  it('invitee gets exactly the role in the invitation, once', async () => {
    const email = `designer.${RUN}@example.com`;
    const inv = await invite(email, 'client_contributor');
    const token = await mintInvitationToken(inv.id);
    const client = await registerInvitee(email);

    const accepted = await client.rpc('accept_invitation', { p_token: token });
    expect(accepted.error).toBeNull();
    expect(accepted.data).toBe(w.orgA.id);

    const { data: m, error: mErr } = await client.from('organisation_memberships').select('role, status, user_id').eq('user_id', (await client.auth.getUser()).data.user!.id).single();
    expect(mErr).toBeNull();
    expect(m).toMatchObject({ role: 'client_contributor', status: 'active' });

    // Re-use of the same token is rejected.
    const again = await client.rpc('accept_invitation', { p_token: token });
    expect(again.error?.message).toBe('invitation_invalid');
    // There is no parameter to choose a role: an extra argument is rejected outright.
    const extra = await client.rpc('accept_invitation', { p_token: token, p_role: 'client_manager' });
    expect(extra.error).not.toBeNull();
  });

  it('a token cannot be redeemed by a different signed-in user', async () => {
    const inv = await invite(`intended.${RUN}@example.com`);
    const token = await mintInvitationToken(inv.id);
    const thief = await createUser('thief');
    const r = await thief.client.rpc('accept_invitation', { p_token: token });
    expect(r.error?.message).toBe('invitation_invalid');
    const { data } = await thief.client.from('organisation_memberships').select('*');
    expect(data).toEqual([]);
  });

  it('expired invitations are rejected', async () => {
    const email = `late.${RUN}@example.com`;
    const inv = await invite(email);
    const token = await mintInvitationToken(inv.id);
    await service.from('invitations').update({ expires_at: new Date(Date.now() - 1000).toISOString() }).eq('id', inv.id);
    const client = await registerInvitee(email);
    expect((await client.rpc('accept_invitation', { p_token: token })).error?.message).toBe('invitation_invalid');
  });

  it('revoked invitations are rejected', async () => {
    const email = `revoked.${RUN}@example.com`;
    const inv = await invite(email);
    const token = await mintInvitationToken(inv.id);
    const rev = await w.admin.client.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', inv.id).select().single();
    expect(rev.error).toBeNull();
    expect(rev.data!.revoked_by).toBe(w.admin.id);
    const client = await registerInvitee(email);
    expect((await client.rpc('accept_invitation', { p_token: token })).error?.message).toBe('invitation_invalid');
  });

  it('resending rotates the token: the old link stops working', async () => {
    const email = `resend.${RUN}@example.com`;
    const inv = await invite(email);
    const oldToken = await mintInvitationToken(inv.id);
    const resend = await w.admin.client.rpc('resend_invitation', { p_invitation_id: inv.id });
    expect(resend.error).toBeNull();
    const { data: queued } = await service.from('notification_outbox').select('dedupe_key').like('dedupe_key', `invitation:${inv.id}:%`);
    expect(queued!.map((q) => q.dedupe_key).sort()).toEqual([`invitation:${inv.id}:send:1`, `invitation:${inv.id}:send:2`]);
    const newToken = await mintInvitationToken(inv.id);
    const client = await registerInvitee(email);
    expect((await client.rpc('accept_invitation', { p_token: oldToken })).error?.message).toBe('invitation_invalid');
    expect((await client.rpc('accept_invitation', { p_token: newToken })).error).toBeNull();
  });

  it('administrators cannot tamper with an invitation beyond revoking it', async () => {
    const inv = await invite(`tamper.${RUN}@example.com`, 'client_contributor');
    const r = await w.admin.client.from('invitations').update({ role: 'client_manager' }).eq('id', inv.id);
    expect(r.error).not.toBeNull();
  });

  it('only one open invitation per email per organisation', async () => {
    const email = `dupe.${RUN}@example.com`;
    await invite(email);
    await expect(invite(email)).rejects.toBeTruthy();
  });

  it('garbage or missing tokens are rejected uniformly', async () => {
    const u = await createUser('guesser');
    for (const t of ['', 'short', randomUUID() + randomUUID()]) {
      expect((await u.client.rpc('accept_invitation', { p_token: t })).error?.message).toBe('invitation_invalid');
    }
    expect((await anonClient().rpc('accept_invitation', { p_token: 'x'.repeat(43) })).error).not.toBeNull();
  });
});
