/**
 * Stage 3 — Milestone 1: proof packages, versions, version files, feedback
 * structure, approval types, package-scoped approvers, website previews.
 * Database / API / storage level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, createUser, directVersion, proofPackage, service, type World } from './fixtures';

let w: World;
type Client = World['managerA']['client'];

beforeAll(async () => {
  w = await buildWorld();
});

async function releasedProof(org: string, project: string, name = `proof-${randomUUID().slice(0, 6)}.pdf`) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${org}/${id}/${name}`, original_filename: name, size_bytes: 10, status: 'available', scan_status: 'clean',
    sha256: 'b'.repeat(64), client_visible: false,
  }).throwOnError();
  return id;
}

const approve = (c: Client, versionId: string) => c.rpc('approve_artwork', {
  p_artwork_version_id: versionId, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(),
});

// ---------------------------------------------------------------------------
describe('proof packages and versions', () => {
  it('clients cannot see draft packages or versions; they can once published; other organisations never', async () => {
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Business card');
    const draft = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], by: w.admin.id });
    expect((await w.managerA.client.from('proof_packages').select('id').eq('id', pkg.id)).data).toEqual([]);
    expect((await w.managerA.client.from('artwork_versions').select('id').eq('id', draft.id)).data).toEqual([]);
    expect((await w.managerA.client.from('artwork_version_files').select('file_id').eq('artwork_version_id', draft.id)).data).toEqual([]);

    await service.from('artwork_version_files').delete().eq('artwork_version_id', draft.id).throwOnError();
    await service.from('artwork_versions').delete().eq('id', draft.id).throwOnError(); // one draft per package
    const v1 = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    expect((await w.managerA.client.from('proof_packages').select('status, current_version_id').eq('id', pkg.id).single()).data)
      .toEqual({ status: 'awaiting_client_review', current_version_id: v1.id });
    expect((await w.managerA.client.from('artwork_version_files').select('file_id').eq('artwork_version_id', v1.id)).data).toHaveLength(1);
    for (const t of ['proof_packages', 'artwork_versions'] as const) {
      expect((await w.managerB.client.from(t).select('id').eq(t === 'proof_packages' ? 'id' : 'proof_package_id', pkg.id)).data, t).toEqual([]);
    }
  });

  it('only the publishing functions create versions: clients and even admins cannot write them directly', async () => {
    const row = { organisation_id: w.orgA.id, project_id: w.projA1.id, proof_package_id: w.pkgA1.id, status: 'draft' };
    expect((await w.admin.client.from('artwork_versions').insert(row)).error).not.toBeNull();
    expect((await w.managerA.client.from('artwork_versions').insert(row)).error).not.toBeNull();
    expect((await w.managerA.client.from('proof_packages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, title: 'Rogue' })).error).not.toBeNull();
    expect((await w.managerA.client.from('artwork_version_files').insert({ artwork_version_id: w.verA1.id, organisation_id: w.orgA.id, file_id: w.fileA1.id })).error).not.toBeNull();
    // Even admins create packages only through create_proof_package() (Milestone 2).
    expect((await w.admin.client.from('proof_packages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, title: 'Brochure' })).error).not.toBeNull();
  });

  it('published files and version details are frozen for everyone, including the service role', async () => {
    const extra = await releasedProof(w.orgA.id, w.projA1.id);
    expect((await service.from('artwork_version_files').insert({ artwork_version_id: w.verA1.id, organisation_id: w.orgA.id, file_id: extra })).error?.message)
      .toMatch(/published_artwork_is_immutable/);
    expect((await service.from('artwork_version_files').delete().eq('artwork_version_id', w.verA1.id)).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await service.from('artwork_versions').update({ notes: 'sneaky edit' }).eq('id', w.verA1.id)).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await service.from('artwork_versions').update({ version_number: 7 }).eq('id', w.verA1.id)).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await service.from('artwork_versions').delete().eq('id', w.verA1.id)).error?.message).toMatch(/published_artwork_is_immutable/);
  });

  it('versions only move forward: a superseded version can never become current again', async () => {
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Label');
    const v1 = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 2, publish: true, by: w.admin.id });
    expect((await service.from('artwork_versions').update({ status: 'published' }).eq('id', v1.id)).error?.message).toMatch(/invalid_version_transition/);
  });

  it('version numbers are unique per package and only one version is current', async () => {
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Catalogue');
    await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    const dup = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], by: w.admin.id });
    expect((await service.from('artwork_versions').update({ status: 'superseded', version_number: 1 }).eq('id', dup.id)).error?.code).toBe('23505');
    const second = await service.from('artwork_versions').update({ status: 'published', version_number: 5 }).eq('id', dup.id);
    expect(second.error?.code).toBe('23505'); // one current (published) version per package
    // …and packages in the same project number independently.
    const other = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Poster');
    await expect(directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: other.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id })).resolves.toBeTruthy();
  });

  it('proof files stay internal until published; their visibility and removal are not manual', async () => {
    const slot = (await w.admin.client.rpc('create_upload_slot', { p_category: 'proof', p_filename: 'logo-v1.pdf', p_size_bytes: 9, p_project_id: w.projA1.id, p_client_visible: true })).data[0];
    expect((await service.from('project_files').select('client_visible').eq('id', slot.file_id).single()).data!.client_visible).toBe(false);
    expect((await w.admin.client.rpc('set_file_visibility', { p_file_id: w.fileA1.id, p_client_visible: false })).error?.message).toBe('proof_visibility_follows_publication');
    expect((await w.admin.client.rpc('remove_file', { p_file_id: w.fileA1.id })).error?.message).toBe('file_is_part_of_published_artwork');
  });
});

// ---------------------------------------------------------------------------
describe('feedback structure', () => {
  it('feedback is permanent: only its status changes; amendments and files are append-only; clients cannot insert directly', async () => {
    const { data: fb } = await service.from('artwork_feedback').select('id').eq('artwork_version_id', w.verA1.id).limit(1).single();
    expect((await service.from('artwork_feedback').update({ body: 'rewritten' }).eq('id', fb!.id)).error?.message).toMatch(/feedback_is_permanent/);
    expect((await service.from('artwork_feedback').delete().eq('id', fb!.id)).error?.message).toMatch(/feedback_is_permanent/);
    expect((await service.from('artwork_feedback').update({ status: 'acknowledged' }).eq('id', fb!.id)).error).toBeNull();
    const am = await service.from('artwork_feedback_amendments').insert({ organisation_id: w.orgA.id, feedback_id: fb!.id, body: 'Also the phone number', created_by: w.managerA.id }).select().single();
    expect((await service.from('artwork_feedback_amendments').update({ body: 'x' }).eq('id', am.data!.id)).error).not.toBeNull();
    expect((await w.managerA.client.from('artwork_feedback').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, kind: 'comment', body: 'x', idempotency_key: randomUUID(),
    })).error).not.toBeNull();
    expect((await w.managerA.client.from('artwork_feedback_amendments').select('body').eq('feedback_id', fb!.id)).data).toEqual([{ body: 'Also the phone number' }]);
    expect((await w.managerB.client.from('artwork_feedback_amendments').select('id').eq('feedback_id', fb!.id)).data).toEqual([]);
  });

  it('the proof package is always derived from the version (cannot be mismatched)', async () => {
    const r = await service.from('artwork_feedback').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, proof_package_id: w.pkgA2.id,
      author_id: w.managerA.id, kind: 'comment', body: 'x', idempotency_key: randomUUID(),
    }).select('proof_package_id').single();
    expect(r.data!.proof_package_id).toBe(w.pkgA1.id);
  });
});

// ---------------------------------------------------------------------------
describe('approval model', () => {
  it('approver authority can be scoped to a single proof package', async () => {
    const u = await createUser('pkg-approver');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_contributor' }).throwOnError();
    await service.from('project_memberships').insert({ project_id: w.projA1.id, organisation_id: w.orgA.id, user_id: u.id }).throwOnError();
    const logo = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Logo');
    const card = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Card');
    const vLogo = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: logo.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    const vCard = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: card.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    await w.admin.client.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: u.id, project_id: w.projA1.id, proof_package_id: logo.id }).throwOnError();

    expect((await approve(u.client, vCard.id)).error?.message).toBe('approval_not_authorised');
    const ok = await approve(u.client, vLogo.id);
    expect(ok.error).toBeNull();
    expect(ok.data).toMatchObject({ approval_type: 'client', proof_package_id: logo.id });
    // The other package is untouched.
    expect((await service.from('proof_packages').select('status').eq('id', card.id).single()).data!.status).toBe('awaiting_client_review');
    expect((await service.from('proof_packages').select('status').eq('id', logo.id).single()).data!.status).toBe('approved');
  });

  it('one authoritative client approval per version; simultaneous approvals collapse to the same record', async () => {
    const u2 = await createUser('second-approver');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u2.id, role: 'client_manager' }).throwOnError();
    await w.admin.client.from('artwork_approval_permissions').insert({ organisation_id: w.orgA.id, user_id: u2.id }).throwOnError();
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Flyer');
    const v = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [await releasedProof(w.orgA.id, w.projA1.id)], n: 1, publish: true, by: w.admin.id });
    const [a, b] = await Promise.all([approve(w.approverA.client, v.id), approve(u2.client, v.id)]);
    expect(a.error ?? b.error).toBeNull();
    expect(a.data.id).toBe(b.data.id);
    const { count } = await service.from('artwork_approvals').select('*', { count: 'exact', head: true }).eq('artwork_version_id', v.id);
    expect(count).toBe(1);
  });

  it('approval types have enforced shapes; an internal approval can never carry a client permission or pose as one', async () => {
    const base = {
      organisation_id: w.orgA.id, project_id: w.projA2.id, artwork_version_id: w.verA2.id, declaration_version: 'internal-v1',
      declaration_text: 'x', project_title: 'x', version_number: 1, artwork_filename: 'x', idempotency_key: randomUUID(),
    };
    expect((await service.from('artwork_approvals').insert({ ...base, approval_type: 'internal', approver_role: 'designated_client_approver', approver_id: w.admin.id })).error?.code).toBe('23514');
    expect((await service.from('artwork_approvals').insert({ ...base, approval_type: 'internal', approver_role: 'red_cherry_administrator', approver_id: w.admin.id, permission_id: w.permA.id })).error?.code).toBe('23514');
    expect((await service.from('artwork_approvals').insert({ ...base, approval_type: 'client', approver_role: 'red_cherry_administrator', approver_id: w.admin.id })).error?.code).toBe('23514');
    const internal = await service.from('artwork_approvals').insert({ ...base, approval_type: 'internal', approver_role: 'red_cherry_administrator', approver_id: w.admin.id }).select().single();
    expect(internal.error).toBeNull();
    // A client approval for the same version is still possible and separate.
    expect((await approve(w.approverA.client, w.verA2.id)).data).toMatchObject({ approval_type: 'client' });
    expect((await service.from('artwork_approval_files').update({ sha256: 'x' }).eq('approval_id', internal.data!.id)).error).toBeNull(); // no rows, but no bypass:
    const files = await service.from('artwork_approval_files').insert({ approval_id: internal.data!.id, organisation_id: w.orgA.id, file_id: w.fileA2.id, original_filename: 'a' }).select().single();
    expect((await service.from('artwork_approval_files').delete().eq('approval_id', files.data!.approval_id)).error).not.toBeNull();
  });

  it('internal approval authority cannot be granted through the API, and only to administrators', async () => {
    expect((await w.admin.client.from('profiles').update({ can_approve_internally: true } as never).eq('id', w.admin.id)).error).not.toBeNull();
    expect((await w.managerA.client.from('profiles').update({ can_approve_internally: true } as never).eq('id', w.managerA.id)).error).not.toBeNull();
    expect((await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.managerA.id)).error?.code).toBe('23514');
    expect((await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id)).error).toBeNull();
  });

  it('projects require client sign-off by default', async () => {
    expect((await service.from('projects').select('client_signoff_required').eq('id', w.projA1.id).single()).data!.client_signoff_required).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe('website previews (addendum v1.4)', () => {
  let site: { id: string };
  beforeAll(async () => {
    site = (await service.from('proof_packages').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, title: 'New website', proof_type: 'website_preview',
      website_name: 'Alpha Café website', staging_origin: 'https://alpha-staging.example.co.nz', created_by: w.admin.id,
    }).select('id').single()).data!;
  });

  it.each([
    'http://alpha-staging.example.co.nz', 'javascript:alert(1)', 'https://user:pass@alpha-staging.example.co.nz',
    'https://localhost/admin', 'https://127.0.0.1/', 'https://10.0.0.5/', 'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/', 'https://intranet.local/', 'https://alpha-staging.example.co.nz/a b', 'ftp://x.example.com/',
  ])('refuses unsafe preview URL %s', async (url) => {
    const r = await service.from('proof_packages').update({ staging_origin: url }).eq('id', site.id);
    expect(r.error?.code).toBe('23514');
  });

  it('accepts a normal https staging URL with path and port', async () => {
    const r = await service.from('proof_packages').update({ staging_origin: 'https://alpha-staging.example.co.nz:8443' }).eq('id', site.id);
    expect(r.error).toBeNull();
    await service.from('proof_packages').update({ staging_origin: 'https://alpha-staging.example.co.nz' }).eq('id', site.id);
  });

  it('website fields cannot be put on an artwork package', async () => {
    expect((await service.from('proof_packages').update({ website_name: 'x' }).eq('id', w.pkgA1.id)).error?.code).toBe('23514');
  });

  it('website versions keep an immutable deployment reference once published', async () => {
    const v = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: site.id, files: [], by: w.admin.id });
    await service.from('artwork_versions').update({ preview_url: 'https://alpha-staging.example.co.nz/', deployment_ref: 'dpl_abc123', source_revision: 'a1b2c3d' }).eq('id', v.id).throwOnError();
    await service.from('artwork_versions').update({ status: 'published', version_number: 1, review_status: 'awaiting_review', published_at: new Date().toISOString() }).eq('id', v.id).throwOnError();
    await service.from('proof_packages').update({ status: 'awaiting_client_review', current_version_id: v.id }).eq('id', site.id).throwOnError();
    expect((await service.from('artwork_versions').update({ deployment_ref: 'dpl_changed' }).eq('id', v.id)).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await service.from('artwork_versions').update({ preview_url: 'https://elsewhere.example.com/' }).eq('id', v.id)).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await w.managerA.client.from('artwork_versions').select('deployment_ref').eq('id', v.id).single()).data!.deployment_ref).toBe('dpl_abc123');
  });

  it('page list: admins maintain it; project members read it once published; other organisations never', async () => {
    expect((await w.admin.client.from('website_pages').insert({ organisation_id: w.orgA.id, proof_package_id: site.id, title: 'Menu', path: '/menu' })).error).toBeNull();
    expect((await w.admin.client.from('website_pages').insert({ organisation_id: w.orgA.id, proof_package_id: site.id, title: 'Bad', path: 'javascript:x' })).error?.code).toBe('23514');
    expect((await w.managerA.client.from('website_pages').insert({ organisation_id: w.orgA.id, proof_package_id: site.id, title: 'X', path: '/x' })).error).not.toBeNull();
    expect((await w.managerA.client.from('website_pages').select('path').eq('proof_package_id', site.id)).data).toEqual([{ path: '/menu' }]);
    expect((await w.managerB.client.from('website_pages').select('path').eq('proof_package_id', site.id)).data).toEqual([]);
  });

  it('feedback items target one page, one URL, or the whole site — never an unsafe URL', async () => {
    const fb = (await service.from('artwork_feedback').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, author_id: w.managerA.id,
      kind: 'change_request', body: 'Website changes', idempotency_key: randomUUID(),
    }).select('id').single());
    expect(fb.error).toBeNull();
    const fid = fb.data!.id;
    const item = (x: Record<string, unknown>) => service.from('artwork_feedback_items').insert({ organisation_id: w.orgA.id, feedback_id: fid, description: 'Change heading', ...x });
    expect((await item({ is_general: true, page_url: 'https://alpha-staging.example.co.nz/menu' })).error?.code).toBe('23514');
    expect((await item({ page_url: 'javascript:alert(1)' })).error?.code).toBe('23514');
    expect((await item({ page_url: 'https://alpha-staging.example.co.nz/menu' })).error).toBeNull();
  });

  it('staging credentials are encrypted in Vault, revealed only to authorised project members, and every reveal is audited', async () => {
    expect((await w.managerA.client.rpc('set_staging_credentials', { p_package_id: site.id, p_username: 'client', p_password: 'S3cret-preview!' })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('set_staging_credentials', { p_package_id: site.id, p_username: 'client', p_password: 'S3cret-preview!' })).error).toBeNull();
    const { data: pkg } = await service.from('proof_packages').select('*').eq('id', site.id).single();
    expect(JSON.stringify(pkg)).not.toContain('S3cret-preview!');
    expect(pkg!.staging_credential_secret_id).toBeTruthy();

    const reveal = await w.managerA.client.rpc('reveal_staging_credentials', { p_package_id: site.id });
    expect(reveal.data).toEqual([{ username: 'client', password: 'S3cret-preview!' }]);
    expect((await w.managerB.client.rpc('reveal_staging_credentials', { p_package_id: site.id })).error?.message).toBe('not_authorised');
    expect((await w.contributorA.client.rpc('reveal_staging_credentials', { p_package_id: site.id })).error).toBeNull(); // assigned to projA1

    const { data: events } = await service.from('activity_events').select('event_type, metadata, client_visible').eq('entity_id', site.id).like('event_type', 'website.staging_credentials%');
    expect(events!.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(events)).not.toContain('S3cret-preview!');
    expect(events!.every((e) => e.client_visible === false)).toBe(true);
    const { data: mail } = await service.from('notification_outbox').select('payload').eq('organisation_id', w.orgA.id);
    expect(JSON.stringify(mail)).not.toContain('S3cret-preview!');
  });

  it('credentials of a draft website package cannot be revealed by clients', async () => {
    const draftSite = (await service.from('proof_packages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, title: 'Draft site', proof_type: 'website_preview', created_by: w.admin.id }).select('id').single()).data!;
    await w.admin.client.rpc('set_staging_credentials', { p_package_id: draftSite.id, p_username: 'u', p_password: 'p' }).throwOnError();
    expect((await w.managerA.client.rpc('reveal_staging_credentials', { p_package_id: draftSite.id })).error?.message).toBe('not_authorised');
  });

  it('the launch checklist and its templates are Red Cherry-only', async () => {
    await service.from('website_launch_checks').insert({ organisation_id: w.orgA.id, proof_package_id: site.id, label: 'Contact forms tested' }).throwOnError();
    expect((await w.admin.client.from('website_launch_checks').select('label').eq('proof_package_id', site.id)).data).toEqual([{ label: 'Contact forms tested' }]);
    expect((await w.managerA.client.from('website_launch_checks').select('label').eq('proof_package_id', site.id)).data).toEqual([]);
    expect(((await w.admin.client.from('launch_checklist_templates').select('label')).data ?? []).length).toBe(9);
    expect((await w.managerA.client.from('launch_checklist_templates').insert({ label: 'Rogue item' })).error).not.toBeNull();
  });
});
