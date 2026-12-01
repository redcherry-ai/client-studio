/**
 * Stage 3 — Milestone 5: client, recorded and internal approvals; website
 * launch readiness. Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];
beforeAll(async () => {
  w = await buildWorld();
  await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id).throwOnError();
});

async function proofFile(project = w.projA1.id, org = w.orgA.id) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${org}/${id}/p.pdf`, original_filename: `card-${id.slice(0, 4)}.pdf`, size_bytes: 10, status: 'available', scan_status: 'clean', sha256: 'f'.repeat(64),
  }).throwOnError();
  return id;
}
async function published(o: { project?: string; website?: boolean; pkg?: string } = {}) {
  const a = w.admin.client;
  const project = o.project ?? w.projA1.id;
  const pkg = o.pkg ?? ((await a.rpc('create_proof_package', {
    p_project_id: project, p_title: o.website ? 'Website' : 'Card', p_proof_type: o.website ? 'website_preview' : 'artwork',
    p_staging_origin: o.website ? 'https://alpha-launch.example.co.nz' : undefined,
  })).data as { id: string }).id;
  const v = (await a.rpc('save_draft_version', o.website
    ? { p_package_id: pkg, p_preview_url: 'https://alpha-launch.example.co.nz/', p_deployment_ref: 'dpl_rel_42' }
    : { p_package_id: pkg })).data as { id: string };
  if (!o.website) await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile(project) }).throwOnError();
  const r = await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() });
  expect(r.error).toBeNull();
  return { pkg, version: v.id };
}
const approve = (c: Client, version: string, decl = 'client-v2') =>
  c.rpc('approve_artwork', { p_artwork_version_id: version, p_declaration_version: decl, p_confirmed: true, p_idempotency_key: randomUUID() });
const internal = (c: Client, version: string, decl = 'internal-v1') =>
  c.rpc('approve_internally', { p_artwork_version_id: version, p_declaration_version: decl, p_confirmed: true, p_idempotency_key: randomUUID() });
const record = (version: string) => w.admin.client.rpc('record_artwork_approval', {
  p_artwork_version_id: version, p_channel: 'email', p_client_contact_name: 'Mere (owner)', p_received_at: new Date().toISOString(),
  p_evidence_notes: 'Email “all good to print”', p_idempotency_key: randomUUID(),
});
const feedback = (version: string, kind = 'change_request') => w.managerA.client.rpc('submit_artwork_feedback', {
  p_version_id: version, p_kind: kind as 'change_request', p_body: 'Change the colour', p_items: [], p_files: [], p_idempotency_key: randomUUID(),
});
const pkgStatus = async (id: string) => (await service.from('proof_packages').select('status').eq('id', id).single()).data!.status;

// ---------------------------------------------------------------------------
describe('open change requests block approval', () => {
  it('every approval path is refused while a change request is open; a comment does not block; resolving unblocks', async () => {
    const p = await published();
    const fb = (await feedback(p.version)).data as { id: string };
    expect((await approve(w.approverA.client, p.version)).error?.message).toBe('approval_blocked_by_change_request');
    expect((await record(p.version)).error?.message).toBe('approval_blocked_by_change_request');
    expect((await internal(w.admin.client, p.version)).error?.message).toBe('approval_blocked_by_change_request');
    await w.admin.client.rpc('set_feedback_status', { p_feedback_id: fb.id, p_status: 'resolved' }).throwOnError();
    await feedback(p.version, 'comment');
    const ok = await approve(w.approverA.client, p.version);
    expect(ok.error).toBeNull();
    expect(await pkgStatus(p.pkg)).toBe('approved');
    // The open comment is settled with the approved version.
    expect((await service.from('artwork_feedback').select('status').eq('artwork_version_id', p.version).eq('kind', 'comment').single()).data!.status).toBe('resolved');
  });

  it('approval and a change request racing on the same version: exactly one wins, never both', async () => {
    for (let i = 0; i < 4; i++) {
      const p = await published();
      const [a, f] = await Promise.all([approve(w.approverA.client, p.version), feedback(p.version)]);
      const approved = a.error === null;
      const changed = f.error === null;
      expect(approved !== changed, `round ${i}: approval ${a.error?.message ?? 'ok'}, feedback ${f.error?.message ?? 'ok'}`).toBe(true);
      expect(await pkgStatus(p.pkg)).toBe(approved ? 'approved' : 'changes_requested');
      if (!approved) expect(a.error?.message).toBe('approval_blocked_by_change_request');
      if (!changed) expect(f.error?.message).toBe('version_approved');
    }
  });

  it('approval racing a new publication: an approval only ever names the version it was given on', async () => {
    const p = await published();
    const v2 = (await w.admin.client.rpc('save_draft_version', { p_package_id: p.pkg })).data as { id: string };
    await w.admin.client.rpc('add_version_file', { p_version_id: v2.id, p_file_id: await proofFile() }).throwOnError();
    const [a] = await Promise.all([
      approve(w.approverA.client, p.version),
      w.admin.client.rpc('publish_artwork_version', { p_version_id: v2.id, p_idempotency_key: randomUUID() }),
    ]);
    if (a.error) expect(a.error.message).toBe('approval_version_not_current');
    else expect(a.data.artwork_version_id).toBe(p.version);
    expect((await service.from('artwork_approvals').select('id').eq('artwork_version_id', v2.id)).data).toEqual([]);
    expect((await service.from('artwork_versions').select('review_status').eq('id', v2.id).single()).data!.review_status).toBe('awaiting_review');
  });
});

// ---------------------------------------------------------------------------
describe('client approval', () => {
  it('does not change the project status (decision B); Red Cherry and the client team are emailed', async () => {
    const before = (await service.from('projects').select('status').eq('id', w.projA1.id).single()).data!.status;
    const p = await published();
    const r = await approve(w.approverA.client, p.version);
    expect(r.error).toBeNull();
    expect((await service.from('projects').select('status').eq('id', w.projA1.id).single()).data!.status).toBe(before);
    const { data: mail } = await service.from('notification_outbox').select('template, recipient_email').or(`dedupe_key.like.approval:${r.data.id}%,dedupe_key.like.approved:${r.data.id}%`);
    expect(mail!.filter((m) => m.template === 'admin_artwork_approved').map((m) => m.recipient_email)).toContain(w.admin.email);
    expect(mail!.filter((m) => m.template === 'client_approval_confirmed').map((m) => m.recipient_email).sort())
      .toEqual([w.managerA.email, w.contributorA.email, w.approverA.email].sort());
  });

  it('administrators cannot give a client approval, even with internal authority', async () => {
    const p = await published();
    expect((await approve(w.admin.client, p.version)).error?.message).toBe('approval_not_authorised');
  });

  it('a recorded approval counts as client sign-off (decision A) and is attributed to the administrator', async () => {
    const p = await published();
    const r = await record(p.version);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ approval_type: 'client_recorded', recorded_by: w.admin.id, approver_id: null, channel: 'email' });
    expect(await pkgStatus(p.pkg)).toBe('approved');
    expect((await approve(w.approverA.client, p.version)).data.id).toBe(r.data.id); // sign-off already exists
  });
});

// ---------------------------------------------------------------------------
describe('Red Cherry internal approval', () => {
  it('needs the separate "can approve for Red Cherry" right (decision C); clients can never call it', async () => {
    const other = await (await import('./fixtures')).createUser('second-admin', { admin: true });
    const p = await published();
    expect((await internal(other.client, p.version)).error?.message).toBe('approval_not_authorised');
    for (const c of [w.managerA.client, w.approverA.client, w.managerB.client]) {
      expect((await internal(c, p.version)).error?.message).toBe('approval_not_authorised');
    }
  });

  it('is recorded separately and does not complete the proof while client sign-off is required (decision D)', async () => {
    const p = await published();
    const r = await internal(w.admin.client, p.version);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ approval_type: 'internal', approver_role: 'red_cherry_administrator', approver_id: w.admin.id, permission_id: null, declaration_version: 'internal-v1' });
    expect(await pkgStatus(p.pkg)).toBe('awaiting_client_review');
    expect((await internal(w.admin.client, p.version)).data.id).toBe(r.data.id); // one internal approval per version
    expect((await service.from('notification_outbox').select('id').like('dedupe_key', `approved:${r.data.id}%`)).data).toEqual([]);
    const c = await approve(w.approverA.client, p.version);
    expect(c.data).toMatchObject({ approval_type: 'client' });
    expect(c.data.id).not.toBe(r.data.id);
    expect(await pkgStatus(p.pkg)).toBe('approved');
    expect((await internal(w.admin.client, p.version, 'client-v2')).error).toBeNull(); // existing record returned first
  });

  it('completes the proof when the project does not require client sign-off', async () => {
    await service.from('projects').update({ client_signoff_required: false }).eq('id', w.projA2.id).throwOnError();
    const p = await published({ project: w.projA2.id });
    expect((await internal(w.admin.client, p.version, 'client-v2')).error?.message).toBe('approval_declaration_outdated');
    expect((await internal(w.admin.client, p.version)).error).toBeNull();
    expect(await pkgStatus(p.pkg)).toBe('approved');
  });
});

// ---------------------------------------------------------------------------
describe('website approval and launch readiness', () => {
  let site: { pkg: string; version: string };
  beforeAll(async () => { site = await published({ website: true }); });

  it('a website approval uses the website wording and records the exact preview and deployment', async () => {
    expect((await approve(w.approverA.client, site.version)).error?.message).toBe('approval_declaration_outdated');
    const r = await approve(w.approverA.client, site.version, 'website-client-v1');
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ website_preview_url: 'https://alpha-launch.example.co.nz/', website_deployment_ref: 'dpl_rel_42', declaration_version: 'website-client-v1' });
  });

  it('launch readiness needs approval and a complete checklist; only administrators change it', async () => {
    const draftSite = await published({ website: true });
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: draftSite.pkg, p_status: 'ready_for_launch' })).error?.message).toBe('website_not_approved');
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'ready_for_launch' })).error?.message).toBe('launch_checklist_incomplete');
    const { data: checks } = await w.admin.client.from('website_launch_checks').select('id').eq('proof_package_id', site.pkg);
    expect((await w.managerA.client.rpc('set_launch_check', { p_check_id: checks![0].id, p_done: true })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.from('website_launch_checks').update({ is_done: true }).eq('id', checks![0].id)).error).not.toBeNull();
    for (const c of checks!) await w.admin.client.rpc('set_launch_check', { p_check_id: c.id, p_done: true }).throwOnError();
    expect((await service.from('website_launch_checks').select('done_by').eq('id', checks![0].id).single()).data!.done_by).toBe(w.admin.id);
    expect((await w.managerA.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'ready_for_launch' })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'launched', p_live_url: 'https://alpha.example.co.nz' })).error?.message).toBe('not_ready_for_launch');
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'ready_for_launch' })).data).toMatchObject({ launch_status: 'ready_for_launch', ready_for_launch_by: w.admin.id });
  });

  it('going live records the live address, emails the client, and is final', async () => {
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'launched', p_live_url: 'http://alpha.example.co.nz' })).error?.message).toBe('unsafe_live_url');
    const r = await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'launched', p_live_url: 'https://alpha.example.co.nz' });
    expect(r.data).toMatchObject({ launch_status: 'launched', live_url: 'https://alpha.example.co.nz', launched_by: w.admin.id });
    expect((await service.from('notification_outbox').select('template').like('dedupe_key', `launched:${site.pkg}%`)).data!.every((m) => m.template === 'client_website_launched')).toBe(true);
    expect((await w.admin.client.rpc('set_launch_status', { p_package_id: site.pkg, p_status: 'not_ready' })).error?.message).toBe('already_launched');
    expect((await w.managerA.client.from('proof_packages').select('launch_status, live_url').eq('id', site.pkg).single()).data).toEqual({ launch_status: 'launched', live_url: 'https://alpha.example.co.nz' });
  });
});
