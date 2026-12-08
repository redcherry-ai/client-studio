import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

const TENANT_TABLES = [
  'organisations', 'organisation_memberships', 'projects', 'project_memberships', 'job_requests',
  'project_messages', 'project_files', 'artwork_versions', 'artwork_feedback',
  'artwork_approval_permissions', 'artwork_approvals', 'internal_notes', 'activity_events',
  // Stage 3
  'proof_packages', 'proof_package_reviewers', 'artwork_version_files', 'artwork_feedback_files',
  'artwork_feedback_amendments', 'artwork_approval_files', 'website_pages', 'artwork_feedback_items', 'website_launch_checks',
  'package_final_files',
  // Brand Hub (v1.5 E2a)
  'brand_profiles', 'brand_profile_members', 'brand_assets', 'brand_asset_versions', 'brand_colours', 'brand_typography',
  'brand_messaging', 'project_brand_asset_references',
  // Approval checklists (v1.5 E3a)
  'approval_checklist_responses',
] as const;

describe('anonymous visitors', () => {
  it('cannot self-register (public sign-up disabled)', async () => {
    const { data, error } = await anonClient().auth.signUp({
      email: `walk-in.${randomUUID()}@example.com`,
      password: 'Correct-Horse-Battery-9',
    });
    expect(error).not.toBeNull();
    expect(data.user).toBeNull();
  });

  it.each([...TENANT_TABLES, 'profiles', 'invitations', 'notification_outbox', 'notification_deliveries', 'approval_declarations',
    'approval_checklist_templates', 'approval_checklist_items', 'approval_checklist_versions', 'approval_checklist_category_defaults'])(
    'cannot read %s',
    async (table) => {
      const { data, error } = await anonClient().from(table).select('*').limit(5);
      expect(error ?? (data && data.length === 0 ? 'empty' : null)).toBeTruthy();
    },
  );

  it('cannot call privileged functions', async () => {
    const a = anonClient();
    for (const [fn, args] of [
      ['accept_invitation', { p_token: 'x'.repeat(43) }],
      ['approve_artwork', { p_artwork_version_id: w.verA1.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() }],
      ['claim_notifications', { p_worker: 'evil' }],
    ] as const) {
      const { error } = await a.rpc(fn, args);
      expect(error, fn).not.toBeNull();
    }
  });
});

describe('cross-organisation isolation (Bravo user looking at Alpha)', () => {
  it.each(TENANT_TABLES)('Bravo manager sees no Alpha rows in %s', async (table) => {
    const { data, error } = await w.managerB.client.from(table).select('*');
    expect(error).toBeNull();
    const leaked = (data ?? []).filter((r: Record<string, unknown>) =>
      r.organisation_id === w.orgA.id || r.id === w.orgA.id);
    expect(leaked).toEqual([]);
  });

  it('Bravo manager cannot see Alpha people', async () => {
    const { data } = await w.managerB.client.from('profiles').select('id');
    const ids = (data ?? []).map((r) => r.id);
    for (const u of [w.managerA, w.contributorA, w.approverA]) expect(ids).not.toContain(u.id);
  });

  it('Alpha users see no Bravo projects, files or approvals', async () => {
    for (const u of [w.managerA, w.approverA, w.contributorA]) {
      for (const table of TENANT_TABLES) {
        const { data } = await u.client.from(table).select('*');
        const leaked = (data ?? []).filter((r: Record<string, unknown>) =>
          r.organisation_id === w.orgB.id || r.id === w.orgB.id);
        expect(leaked, `${u.email} ${table}`).toEqual([]);
      }
    }
  });

  it('Bravo manager cannot write into Alpha', async () => {
    const c = w.managerB.client;
    const attempts = [
      c.from('project_messages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, body: 'hi', idempotency_key: randomUUID() }),
      c.from('job_requests').insert({ organisation_id: w.orgA.id, title: 'sneaky', idempotency_key: randomUUID() }),
      c.from('artwork_feedback').insert({
        organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id,
        kind: 'comment', body: 'x', idempotency_key: randomUUID(),
      }),
      c.from('project_files').insert({
        organisation_id: w.orgA.id, project_id: w.projA1.id, category: 'source', bucket: 'quarantine',
        object_path: `${w.orgA.id}/${randomUUID()}/x.pdf`, original_filename: 'x.pdf', size_bytes: 10,
      }),
    ];
    for (const a of attempts) expect((await a).error).not.toBeNull();
  });

  it('a Bravo row cannot be re-parented onto an Alpha project (composite FK)', async () => {
    // Even the service role cannot attach a Bravo message to an Alpha project.
    const { service } = await import('./fixtures');
    const { error } = await service.from('project_messages').insert({
      organisation_id: w.orgB.id, project_id: w.projA1.id, author_id: w.admin.id, body: 'x', idempotency_key: randomUUID(),
    });
    expect(error?.code).toBe('23503');
  });

  it('Bravo manager cannot update or delete Alpha data', async () => {
    const c = w.managerB.client;
    const upd = await c.from('projects').update({ title: 'pwned' }).eq('id', w.projA1.id).select();
    expect(upd.error ?? upd.data).toSatisfy((r: unknown) => r !== null && (!Array.isArray(r) || r.length === 0));
    const del = await c.from('job_requests').delete().eq('organisation_id', w.orgA.id).select();
    expect(del.error ?? del.data).toSatisfy((r: unknown) => r !== null && (!Array.isArray(r) || r.length === 0));
  });
});

describe('within-organisation scoping', () => {
  it('client manager sees every project of their organisation', async () => {
    const { data } = await w.managerA.client.from('projects').select('id');
    expect(data!.map((p) => p.id).sort()).toEqual([w.projA1.id, w.projA2.id].sort());
  });

  it('client contributor sees only assigned projects', async () => {
    const { data } = await w.contributorA.client.from('projects').select('id');
    expect(data!.map((p) => p.id)).toEqual([w.projA1.id]);
    const files = await w.contributorA.client.from('project_files').select('id, project_id');
    expect(files.data!.every((f) => f.project_id === w.projA1.id)).toBe(true);
    const versions = await w.contributorA.client.from('artwork_versions').select('id');
    expect(versions.data!.map((v) => v.id)).toEqual([w.verA1.id]);
  });

  it('client contributor cannot create job requests (managers only)', async () => {
    const { error } = await w.contributorA.client.from('job_requests')
      .insert({ organisation_id: w.orgA.id, title: 'Contributor request', idempotency_key: randomUUID() });
    expect(error).not.toBeNull();
  });

  it('client manager can create a draft job request but not pre-submit or attach it to a project', async () => {
    const ok = await w.managerA.client.from('job_requests')
      .insert({ organisation_id: w.orgA.id, title: 'Manager draft', idempotency_key: randomUUID() }).select().single();
    expect(ok.error).toBeNull();
    expect(ok.data!.status).toBe('draft');
    const sub = await w.managerA.client.from('job_requests').update({ status: 'submitted' }).eq('id', ok.data!.id).select();
    expect(sub.error).not.toBeNull();
    const att = await w.managerA.client.from('job_requests').update({ project_id: w.projA1.id }).eq('id', ok.data!.id).select();
    expect(att.error).not.toBeNull();
  });

  it('internal notes are invisible to every client role', async () => {
    for (const u of [w.managerA, w.contributorA, w.approverA]) {
      const { data } = await u.client.from('internal_notes').select('*');
      expect(data).toEqual([]);
      const ins = await u.client.from('internal_notes').insert({ organisation_id: w.orgA.id, body: 'x' });
      expect(ins.error).not.toBeNull();
    }
    const { data } = await w.admin.client.from('internal_notes').select('*').eq('organisation_id', w.orgA.id);
    expect(data!.length).toBe(1);
  });

  it('draft proofs are hidden from clients', async () => {
    const { service } = await import('./fixtures');
    const { directVersion } = await import('./fixtures');
    const draft = { data: await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: w.pkgA1.id, files: [w.fileA1.id], by: w.admin.id }) };
    const { data } = await w.managerA.client.from('artwork_versions').select('id').eq('id', draft.data!.id);
    expect(data).toEqual([]);
    const adminView = await w.admin.client.from('artwork_versions').select('id').eq('id', draft.data!.id);
    expect(adminView.data!.length).toBe(1);
  });

  it('notification outbox and invitations are invisible to clients', async () => {
    for (const t of ['notification_outbox', 'notification_deliveries', 'invitations']) {
      const { data, error } = await w.managerA.client.from(t).select('id');
      expect(error ?? data).toSatisfy((r: unknown) => r !== null && (!Array.isArray(r) || r.length === 0));
    }
  });
});
