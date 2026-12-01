/**
 * Stage 3 — Milestone 2: administrator publishing of artwork proofs and
 * website previews. Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
beforeAll(async () => {
  w = await buildWorld();
});

type FileOpts = { project?: string; org?: string; status?: string; scan?: string; category?: string };
async function proofFile(name: string, o: FileOpts = {}) {
  const id = randomUUID();
  const org = o.org ?? w.orgA.id;
  const clean = (o.status ?? 'available') === 'available';
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: o.project ?? w.projA1.id, uploaded_by: w.admin.id, category: o.category ?? 'proof',
    bucket: clean ? 'project-files' : 'quarantine', object_path: `${org}/${id}/${name}`, original_filename: name, size_bytes: 2048,
    status: o.status ?? 'available', scan_status: o.scan ?? (clean ? 'clean' : 'pending'), sha256: clean ? 'c'.repeat(64) : null, client_visible: false,
  }).throwOnError();
  return id;
}

const admin = () => w.admin.client;
async function newPackage(title: string, project = w.projA1.id) {
  const r = await admin().rpc('create_proof_package', { p_project_id: project, p_title: title, p_description: 'Front and back' });
  expect(r.error).toBeNull();
  return r.data as { id: string; status: string };
}
async function draft(pkg: string, extra: Record<string, unknown> = {}) {
  const r = await admin().rpc('save_draft_version', { p_package_id: pkg, p_notes: 'Please check the phone number', p_requested_review_date: '2026-12-10', ...extra });
  expect(r.error).toBeNull();
  return r.data as { id: string; status: string };
}
const publish = (version: string, key = randomUUID()) => admin().rpc('publish_artwork_version', { p_version_id: version, p_idempotency_key: key });
const outbox = (version: string) => service.from('notification_outbox').select('recipient_email, template, payload').like('dedupe_key', `proof.published:${version}%`);

// ---------------------------------------------------------------------------
describe('only Red Cherry administrators publish', () => {
  it('clients and anonymous visitors cannot call any publishing function', async () => {
    const v = await draft((await newPackage('Menu board')).id);
    for (const c of [w.managerA.client, w.approverA.client, w.contributorA.client, anonClient()]) {
      expect((await c.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Rogue' })).error).not.toBeNull();
      expect((await c.rpc('save_draft_version', { p_package_id: w.pkgA1.id })).error).not.toBeNull();
      expect((await c.rpc('add_version_file', { p_version_id: v.id, p_file_id: w.fileA1.id })).error).not.toBeNull();
      expect((await c.rpc('remove_version_file', { p_version_id: v.id, p_file_id: w.fileA1.id })).error).not.toBeNull();
      expect((await c.rpc('discard_draft_version', { p_version_id: v.id })).error).not.toBeNull();
      expect((await c.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() })).error).not.toBeNull();
    }
    expect((await service.from('artwork_versions').select('status').eq('id', v.id).single()).data!.status).toBe('draft');
  });
});

// ---------------------------------------------------------------------------
describe('artwork publishing', () => {
  it('publishes v1: numbered, files snapshotted and shared, package awaiting review, clients told; nothing leaks to other organisations', async () => {
    const pkg = await newPackage('Business card');
    expect(pkg.status).toBe('draft');
    const v = await draft(pkg.id);
    const f1 = await proofFile('card-front.pdf');
    const f2 = await proofFile('card-back.pdf');
    for (const f of [f1, f2]) expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: f })).error).toBeNull();

    // Draft is invisible to the client.
    expect((await w.managerA.client.from('proof_packages').select('id').eq('id', pkg.id)).data).toEqual([]);

    const r = await publish(v.id);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ status: 'published', version_number: 1, review_status: 'awaiting_review', requested_review_date: '2026-12-10' });

    const files = (await service.from('artwork_version_files').select('original_filename, size_bytes, sha256').eq('artwork_version_id', v.id)).data!;
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.sha256 === 'c'.repeat(64) && f.size_bytes === 2048)).toBe(true);
    expect((await service.from('project_files').select('client_visible').in('id', [f1, f2])).data!.every((f) => f.client_visible)).toBe(true);

    expect((await w.managerA.client.from('proof_packages').select('status, current_version_id').eq('id', pkg.id).single()).data)
      .toEqual({ status: 'awaiting_client_review', current_version_id: v.id });
    expect((await w.contributorA.client.from('artwork_version_files').select('file_id').eq('artwork_version_id', v.id)).data).toHaveLength(2);
    expect((await w.managerB.client.from('artwork_versions').select('id').eq('id', v.id)).data).toEqual([]);
    expect((await w.managerB.client.from('project_files').select('id').in('id', [f1, f2])).data).toEqual([]);

    const mail = (await outbox(v.id)).data!;
    expect(mail.map((m) => m.recipient_email).sort()).toEqual([w.managerA.email, w.contributorA.email, w.approverA.email].sort());
    expect(mail.every((m) => m.template === 'client_proof_ready')).toBe(true);
    expect(JSON.stringify(mail)).not.toContain('card-front.pdf'); // emails carry no file details

    const { data: ev } = await w.managerA.client.from('activity_events').select('event_type').eq('entity_id', v.id).eq('event_type', 'proof.published');
    expect(ev).toHaveLength(1);
  });

  it('a retried publish returns the same version and creates nothing extra; a reused key is refused', async () => {
    const pkg = await newPackage('Flyer');
    const v = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('flyer.pdf') }).throwOnError();
    const key = randomUUID();
    const [a, b] = await Promise.all([publish(v.id, key), publish(v.id, key)]);
    expect(a.error ?? b.error).toBeNull();
    expect(a.data.id).toBe(b.data.id);
    expect((await publish(v.id, key)).data.version_number).toBe(1);
    const { count } = await service.from('artwork_versions').select('*', { count: 'exact', head: true }).eq('proof_package_id', pkg.id);
    expect(count).toBe(1);
    expect((await outbox(v.id)).data!.length).toBe(3); // one email per client, not per attempt

    const v2 = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v2.id, p_file_id: await proofFile('flyer-2.pdf') }).throwOnError();
    expect((await publish(v2.id, key)).error?.message).toBe('idempotency_key_reused');
  });

  it('concurrent publishes of the same draft with different keys: exactly one wins', async () => {
    const pkg = await newPackage('Poster');
    const v = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('poster.pdf') }).throwOnError();
    const results = await Promise.all([publish(v.id), publish(v.id), publish(v.id)]);
    expect(results.filter((r) => r.error === null)).toHaveLength(1);
    expect(results.filter((r) => r.error?.message === 'version_not_draft')).toHaveLength(2);
  });

  it('versions are numbered sequentially per package, even when published in quick succession', async () => {
    const pkg = await newPackage('Catalogue');
    const numbers: number[] = [];
    for (let i = 0; i < 4; i++) {
      const v = await draft(pkg.id);
      await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile(`catalogue-${i}.pdf`) }).throwOnError();
      numbers.push((await publish(v.id)).data.version_number);
    }
    expect(numbers).toEqual([1, 2, 3, 4]);
    const { data } = await service.from('artwork_versions').select('version_number, status').eq('proof_package_id', pkg.id).order('version_number');
    expect(data!.map((d) => d.status)).toEqual(['superseded', 'superseded', 'superseded', 'published']);
    // Another package in the same project starts again at 1.
    const other = await newPackage('Catalogue cover');
    const ov = await draft(other.id);
    await admin().rpc('add_version_file', { p_version_id: ov.id, p_file_id: await proofFile('cover.pdf') }).throwOnError();
    expect((await publish(ov.id)).data.version_number).toBe(1);
  });

  it('a revision supersedes the previous version and its open feedback, keeps history, and tells clients it was revised', async () => {
    const pkg = await newPackage('Shop sign');
    const v1 = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v1.id, p_file_id: await proofFile('sign-v1.pdf') }).throwOnError();
    await publish(v1.id).then((r) => expect(r.error).toBeNull());
    const fb = (await service.from('artwork_feedback').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: v1.id, author_id: w.managerA.id,
      kind: 'change_request', body: 'Make the logo bigger', idempotency_key: randomUUID(),
    }).select('id').single()).data!;

    const v2 = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v2.id, p_file_id: await proofFile('sign-v2.pdf') }).throwOnError();
    expect((await publish(v2.id)).data).toMatchObject({ version_number: 2, status: 'published' });

    expect((await service.from('artwork_versions').select('status, review_status').eq('id', v1.id).single()).data)
      .toMatchObject({ status: 'superseded' });
    expect((await service.from('artwork_feedback').select('status, body').eq('id', fb.id).single()).data)
      .toEqual({ status: 'superseded', body: 'Make the logo bigger' });
    expect((await w.managerA.client.from('artwork_versions').select('version_number').eq('proof_package_id', pkg.id).order('version_number')).data)
      .toEqual([{ version_number: 1 }, { version_number: 2 }]);
    expect((await outbox(v2.id)).data!.every((m) => m.template === 'client_proof_revised')).toBe(true);
  });

  it('files that have not passed the security scan cannot be published', async () => {
    const pkg = await newPackage('Banner');
    const v = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('banner.pdf') }).throwOnError();
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('banner-hi-res.pdf', { status: 'quarantined' }) }).throwOnError();
    expect((await publish(v.id)).error?.message).toBe('files_not_ready');
    expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('evil.pdf', { status: 'rejected', scan: 'infected' }) })).error?.message)
      .toBe('file_not_available');
    expect((await service.from('artwork_versions').select('status').eq('id', v.id).single()).data!.status).toBe('draft');
  });

  it('a version needs artwork; files must be proofs from the same project', async () => {
    const pkg = await newPackage('Label');
    const v = await draft(pkg.id);
    expect((await publish(v.id)).error?.message).toBe('no_artwork_files');
    expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: w.fileB1.id })).error?.message).toBe('file_not_in_project');
    expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: w.fileA2.id })).error?.message).toBe('file_not_in_project');
    expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('brief.pdf', { category: 'client_document' }) })).error?.message)
      .toBe('not_a_proof_file');
    expect((await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('shot.png'), p_role: 'screenshot' })).error?.message)
      .toBe('invalid_file_role');
    expect((await admin().rpc('save_draft_version', { p_package_id: pkg.id, p_preview_url: 'https://x.example.com/' })).error?.message)
      .toBe('website_fields_on_artwork');
  });

  it('there is one draft per package; drafts can be edited and discarded, published versions cannot', async () => {
    const pkg = await newPackage('Sticker');
    const a = await draft(pkg.id);
    const b = await draft(pkg.id, { p_notes: 'Updated note' });
    expect(b.id).toBe(a.id);
    const f = await proofFile('sticker.pdf');
    await admin().rpc('add_version_file', { p_version_id: a.id, p_file_id: f }).throwOnError();
    expect((await admin().rpc('remove_version_file', { p_version_id: a.id, p_file_id: f })).error).toBeNull();
    expect((await admin().rpc('discard_draft_version', { p_version_id: a.id })).error).toBeNull();
    expect((await service.from('artwork_versions').select('id').eq('id', a.id)).data).toEqual([]);

    const c = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: c.id, p_file_id: f }).throwOnError();
    await publish(c.id);
    expect((await admin().rpc('discard_draft_version', { p_version_id: c.id })).error?.message).toBe('published_artwork_is_immutable');
    expect((await admin().rpc('remove_version_file', { p_version_id: c.id, p_file_id: f })).error?.message).toMatch(/published_artwork_is_immutable/);
    expect((await admin().rpc('add_version_file', { p_version_id: c.id, p_file_id: await proofFile('late.pdf') })).error?.message).toBe('published_artwork_is_immutable');
  });

  it('chosen reviewers are the only people emailed', async () => {
    const pkg = await newPackage('Invitation');
    await admin().from('proof_package_reviewers').insert({ proof_package_id: pkg.id, organisation_id: w.orgA.id, user_id: w.approverA.id }).throwOnError();
    const v = await draft(pkg.id);
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('invite.pdf') }).throwOnError();
    await publish(v.id);
    expect((await outbox(v.id)).data!.map((m) => m.recipient_email)).toEqual([w.approverA.email]);
    // A reviewer from another organisation cannot be added.
    expect((await admin().from('proof_package_reviewers').insert({ proof_package_id: pkg.id, organisation_id: w.orgA.id, user_id: w.managerB.id })).error).not.toBeNull();
  });

  it('closed projects cannot receive new proofs', async () => {
    const p = (await service.from('projects').insert({ organisation_id: w.orgA.id, title: 'Old job', created_by: w.admin.id, status: 'archived' }).select('id').single()).data!;
    expect((await admin().rpc('create_proof_package', { p_project_id: p.id, p_title: 'Late artwork' })).error?.message).toBe('project_closed');
  });
});

// ---------------------------------------------------------------------------
describe('website preview publishing', () => {
  let site: string;
  beforeAll(async () => {
    const r = await admin().rpc('create_proof_package', {
      p_project_id: w.projA1.id, p_title: 'Website', p_proof_type: 'website_preview', p_website_name: 'Alpha Café', p_staging_origin: 'https://Alpha-Staging.example.co.nz/home?x=1',
    });
    expect(r.error).toBeNull();
    site = r.data.id;
    expect(r.data.staging_origin).toBe('https://alpha-staging.example.co.nz');
  });

  it('seeds the launch checklist from the templates', async () => {
    expect((await service.from('website_launch_checks').select('label').eq('proof_package_id', site)).data).toHaveLength(9);
  });

  it('refuses unsafe staging sites and preview URLs outside the staging site', async () => {
    expect((await admin().rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Bad', p_proof_type: 'website_preview', p_staging_origin: 'https://169.254.169.254/' })).error?.message)
      .toBe('unsafe_preview_url');
    for (const [url, err] of [
      ['https://evil.example.com/', 'preview_url_outside_staging_site'],
      ['http://alpha-staging.example.co.nz/', 'unsafe_preview_url'],
      ['javascript:alert(1)', 'unsafe_preview_url'],
      ['https://alpha-staging.example.co.nz@evil.example.com/', 'unsafe_preview_url'],
    ]) {
      expect((await admin().rpc('save_draft_version', { p_package_id: site, p_preview_url: url, p_deployment_ref: 'dpl_1' })).error?.message, url).toBe(err);
    }
  });

  it('needs a preview URL and a deployment reference; publishes with screenshots; reference is recorded', async () => {
    const v = await draft(site, { p_preview_url: 'https://alpha-staging.example.co.nz/', p_deployment_ref: null });
    expect((await publish(v.id)).error?.message).toBe('preview_url_and_deployment_required');
    await draft(site, { p_preview_url: 'https://alpha-staging.example.co.nz/', p_deployment_ref: 'dpl_7f3a', p_source_revision: 'a1b2c3d' });
    await admin().rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile('home-desktop.png'), p_role: 'screenshot' }).throwOnError();
    const r = await publish(v.id);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ version_number: 1, deployment_ref: 'dpl_7f3a', preview_url: 'https://alpha-staging.example.co.nz/' });
    const mail = (await outbox(v.id)).data!;
    expect(mail[0].payload).toMatchObject({ proof_type: 'website_preview', version_number: 1 });
    expect(JSON.stringify(mail)).not.toContain('dpl_7f3a');
  });
});
