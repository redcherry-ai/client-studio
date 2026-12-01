/**
 * Stage 3 — Milestone 3: client review and feedback (artwork + website).
 * Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['managerA']['client'];
beforeAll(async () => {
  w = await buildWorld();
});

async function file(name: string, o: { by?: string; category?: string; status?: string; project?: string; org?: string } = {}) {
  const id = randomUUID();
  const org = o.org ?? w.orgA.id;
  const status = o.status ?? 'available';
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: o.project ?? w.projA1.id, uploaded_by: o.by ?? w.managerA.id, category: o.category ?? 'feedback',
    bucket: status === 'available' ? 'project-files' : 'quarantine', object_path: `${org}/${id}/${name}`, original_filename: name, size_bytes: 500,
    status, scan_status: status === 'available' ? 'clean' : 'pending', sha256: status === 'available' ? 'd'.repeat(64) : null,
    client_visible: o.category === 'proof' ? false : undefined,
  }).throwOnError();
  return id;
}

/** Publishes a fresh version through the real admin functions. */
async function published(opts: { project?: string; website?: boolean } = {}) {
  const a = w.admin.client;
  const project = opts.project ?? w.projA1.id;
  const pkg = (await a.rpc('create_proof_package', {
    p_project_id: project, p_title: opts.website ? 'Site' : 'Card', p_proof_type: opts.website ? 'website_preview' : 'artwork',
    p_staging_origin: opts.website ? 'https://alpha-preview.example.co.nz' : undefined,
  })).data as { id: string };
  const v = (await a.rpc('save_draft_version', opts.website
    ? { p_package_id: pkg.id, p_preview_url: 'https://alpha-preview.example.co.nz/', p_deployment_ref: 'dpl_x' }
    : { p_package_id: pkg.id })).data as { id: string };
  if (!opts.website) await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await file('card.pdf', { by: w.admin.id, category: 'proof', project }) }).throwOnError();
  const r = await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() });
  expect(r.error).toBeNull();
  return { pkg: pkg.id, version: v.id };
}

const submit = (c: Client, version: string, x: { kind?: string; body?: string | null; items?: unknown[]; files?: unknown[]; key?: string } = {}) =>
  c.rpc('submit_artwork_feedback', {
    p_version_id: version, p_kind: (x.kind ?? 'change_request') as 'change_request', p_body: x.body === undefined ? 'Please make the logo bigger' : (x.body as string),
    p_items: (x.items ?? []) as never, p_files: (x.files ?? []) as never, p_idempotency_key: x.key ?? randomUUID(),
  });

// ---------------------------------------------------------------------------
describe('artwork feedback', () => {
  it('a change request is linked to the exact version, moves it to "changes requested" and tells Red Cherry at once', async () => {
    const p = await published();
    const r = await submit(w.managerA.client, p.version);
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ artwork_version_id: p.version, proof_package_id: p.pkg, author_id: w.managerA.id, status: 'submitted', kind: 'change_request' });
    expect((await service.from('artwork_versions').select('review_status').eq('id', p.version).single()).data!.review_status).toBe('changes_requested');
    expect((await w.managerA.client.from('proof_packages').select('status').eq('id', p.pkg).single()).data!.status).toBe('changes_requested');
    const { data: mail } = await service.from('notification_outbox').select('template, recipient_email, payload').eq('dedupe_key', `feedback:${r.data.id}:${w.admin.id}`);
    expect(mail).toHaveLength(1);
    expect(mail![0].template).toBe('admin_changes_requested');
    expect(JSON.stringify(mail![0].payload)).not.toContain('logo bigger'); // the email points to the portal; the text stays there
  });

  it('a comment leaves every status unchanged', async () => {
    const p = await published();
    expect((await submit(w.contributorA.client, p.version, { kind: 'comment', body: 'Looks great so far' })).error).toBeNull();
    expect((await service.from('proof_packages').select('status').eq('id', p.pkg).single()).data!.status).toBe('awaiting_client_review');
  });

  it('retries return the same feedback; a key cannot be reused by someone else', async () => {
    const p = await published();
    const key = randomUUID();
    const [a, b] = await Promise.all([submit(w.managerA.client, p.version, { key }), submit(w.managerA.client, p.version, { key })]);
    expect(a.error ?? b.error).toBeNull();
    expect(a.data.id).toBe(b.data.id);
    const { count } = await service.from('artwork_feedback').select('*', { count: 'exact', head: true }).eq('artwork_version_id', p.version);
    expect(count).toBe(1);
    expect((await submit(w.approverA.client, p.version, { key })).error?.message).toBe('idempotency_key_reused');
  });

  it('superseded, approved and draft versions do not take feedback', async () => {
    const p = await published();
    const v2 = (await w.admin.client.rpc('save_draft_version', { p_package_id: p.pkg })).data as { id: string };
    expect((await submit(w.managerA.client, v2.id)).error?.message).toBe('not_authorised'); // draft: invisible
    await w.admin.client.rpc('add_version_file', { p_version_id: v2.id, p_file_id: await file('card-2.pdf', { by: w.admin.id, category: 'proof' }) }).throwOnError();
    await w.admin.client.rpc('publish_artwork_version', { p_version_id: v2.id, p_idempotency_key: randomUUID() }).throwOnError();
    expect((await submit(w.managerA.client, p.version)).error?.message).toBe('version_superseded');

    const q = await published();
    const ok = await w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: q.version, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() });
    expect(ok.error).toBeNull();
    expect((await submit(w.managerA.client, q.version)).error?.message).toBe('version_approved');
  });

  it('only people with access to the project can give feedback; not other organisations, unassigned contributors, administrators or visitors', async () => {
    const p = await published();
    const onA2 = await published({ project: w.projA2.id });
    expect((await submit(w.managerB.client, p.version)).error?.message).toBe('not_authorised');
    expect((await submit(w.contributorA.client, onA2.version)).error?.message).toBe('not_authorised');
    expect((await submit(w.admin.client, p.version)).error?.message).toBe('not_authorised');
    expect((await submit(anonClient(), p.version)).error).not.toBeNull();
    expect((await service.from('artwork_feedback').select('id').eq('artwork_version_id', p.version)).data).toEqual([]);
  });

  it('empty feedback and website items on artwork are refused', async () => {
    const p = await published();
    expect((await submit(w.managerA.client, p.version, { body: '  ' })).error?.message).toBe('feedback_empty');
    expect((await submit(w.managerA.client, p.version, { items: [{ general: true, description: 'x' }] })).error?.message).toBe('items_are_for_websites');
  });
});

// ---------------------------------------------------------------------------
describe('feedback files (annotated PDFs, supporting files)', () => {
  it('attachments must be the author’s own feedback uploads on this project, used once; annotated PDFs must be PDFs', async () => {
    const p = await published();
    const mine = await file('marked-up.pdf');
    const cases: Array<[unknown[], string]> = [
      [[{ file_id: await file('theirs.pdf', { by: w.approverA.id }), kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: await file('proof.pdf', { category: 'source' }), kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: await file('other.pdf', { project: w.projA2.id }), kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: await file('virus.pdf', { status: 'rejected' }), kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: await file('not-sent.pdf', { status: 'pending_upload' }), kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: w.fileB1.id, kind: 'supporting' }], 'invalid_feedback_file'],
      [[{ file_id: await file('photo.png'), kind: 'annotated_pdf' }], 'annotated_pdf_must_be_pdf'],
    ];
    for (const [files, err] of cases) expect((await submit(w.managerA.client, p.version, { files })).error?.message, err).toBe(err);

    const ok = await submit(w.managerA.client, p.version, { body: null, files: [{ file_id: mine, kind: 'annotated_pdf' }, { file_id: await file('still-scanning.png', { status: 'quarantined' }), kind: 'supporting' }] });
    expect(ok.error).toBeNull();
    expect(ok.data.body).toBeNull();
    expect((await submit(w.managerA.client, p.version, { files: [{ file_id: mine, kind: 'annotated_pdf' }] })).error?.message).toBe('invalid_feedback_file');
    expect((await service.from('artwork_feedback_files').select('kind').eq('feedback_id', ok.data.id).order('kind')).data!.map((f) => f.kind)).toEqual(['annotated_pdf', 'supporting']);
  });

  it('annotated PDFs are private: the project team and Red Cherry can see them, other organisations and visitors cannot', async () => {
    const p = await published();
    const pdf = await file('notes-on-card.pdf');
    await submit(w.managerA.client, p.version, { files: [{ file_id: pdf, kind: 'annotated_pdf' }] }).then((r) => expect(r.error).toBeNull());
    expect((await w.contributorA.client.from('project_files').select('id').eq('id', pdf)).data).toHaveLength(1);
    expect((await w.admin.client.from('project_files').select('id').eq('id', pdf)).data).toHaveLength(1);
    expect((await w.managerB.client.from('project_files').select('id').eq('id', pdf)).data).toEqual([]);
    expect((await w.managerB.client.from('artwork_feedback_files').select('file_id').eq('file_id', pdf)).data).toEqual([]);
    expect((await anonClient().from('project_files').select('id').eq('id', pdf)).data ?? []).toEqual([]);
    const { data: obj } = await service.from('project_files').select('bucket').eq('id', pdf).single();
    const { data: bucket } = await service.storage.getBucket(obj!.bucket);
    expect(bucket!.public).toBe(false);
  });

  it('a scanned feedback upload does not trigger a second "client upload" email', async () => {
    const p = await published();
    const id = await file('late-scan.pdf', { status: 'quarantined' });
    await submit(w.managerA.client, p.version, { files: [{ file_id: id, kind: 'annotated_pdf' }] }).then((r) => expect(r.error).toBeNull());
    await service.rpc('record_scan_result', { p_file_id: id, p_result: 'clean', p_sha256: 'e'.repeat(64) }).throwOnError();
    expect((await service.from('notification_outbox').select('id').like('dedupe_key', `upload:${id}%`)).data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('website feedback items', () => {
  it('items target a listed page, a URL on the staging site, or the site in general; screenshots attach to an item', async () => {
    const p = await published({ website: true });
    const page = (await w.admin.client.from('website_pages').insert({ organisation_id: w.orgA.id, proof_package_id: p.pkg, title: 'Menu', path: '/menu' }).select('id').single()).data!;
    const other = await published({ website: true });
    const foreign = (await w.admin.client.from('website_pages').insert({ organisation_id: w.orgA.id, proof_package_id: other.pkg, title: 'X', path: '/x' }).select('id').single()).data!;

    expect((await submit(w.managerA.client, p.version, { items: [{ page_id: foreign.id, description: 'x' }] })).error?.message).toBe('invalid_page');
    expect((await submit(w.managerA.client, p.version, { items: [{ page_url: 'https://evil.example.com/', description: 'x' }] })).error?.message).toBe('invalid_page_url');
    expect((await submit(w.managerA.client, p.version, { items: [{ page_url: 'javascript:alert(1)', description: 'x' }] })).error?.message).toBe('invalid_page_url');
    expect((await submit(w.managerA.client, p.version, { items: [{ general: true, description: '' }] })).error?.message).toBe('item_description_required');
    expect((await submit(w.managerA.client, p.version, { items: [{ general: true, description: 'x' }], files: [{ file_id: await file('s.png'), kind: 'supporting', item_index: 2 }] })).error?.message).toBe('invalid_feedback');

    const shot = await file('menu-mobile.png');
    const r = await submit(w.managerA.client, p.version, {
      body: null,
      items: [
        { page_id: page.id, description: 'Prices are cut off on mobile' },
        { page_url: 'https://alpha-preview.example.co.nz/contact?ref=1', description: 'Phone number is wrong' },
        { general: true, description: 'Fonts feel a bit small' },
      ],
      files: [{ file_id: shot, kind: 'supporting', item_index: 1 }],
    });
    expect(r.error).toBeNull();
    const { data: items } = await w.managerA.client.from('artwork_feedback_items').select('id, website_page_id, page_url, is_general, status').eq('feedback_id', r.data.id).order('sort_order');
    expect(items!.map((i) => [Boolean(i.website_page_id), i.page_url, i.is_general, i.status])).toEqual([
      [true, null, false, 'submitted'], [false, 'https://alpha-preview.example.co.nz/contact?ref=1', false, 'submitted'], [false, null, true, 'submitted'],
    ]);
    expect((await service.from('artwork_feedback_files').select('feedback_item_id').eq('file_id', shot).single()).data!.feedback_item_id).toBe(items![0].id);
    expect((await w.managerB.client.from('artwork_feedback_items').select('id').eq('feedback_id', r.data.id)).data).toEqual([]);
  });

  it('clients can reveal the staging login of a published preview; the reveal is logged', async () => {
    const p = await published({ website: true });
    await w.admin.client.rpc('set_staging_credentials', { p_package_id: p.pkg, p_username: 'preview', p_password: 'Kowhai-preview-7' }).throwOnError();
    expect((await w.contributorA.client.rpc('reveal_staging_credentials', { p_package_id: p.pkg })).data).toEqual([{ username: 'preview', password: 'Kowhai-preview-7' }]);
    const { data } = await service.from('activity_events').select('actor_id').eq('entity_id', p.pkg).eq('event_type', 'website.staging_credentials_viewed');
    expect(data!.map((e) => e.actor_id)).toContain(w.contributorA.id);
  });
});

// ---------------------------------------------------------------------------
describe('amendments', () => {
  it('only the author can add a clarification, and only while the feedback is open', async () => {
    const p = await published();
    const fb = (await submit(w.managerA.client, p.version)).data;
    expect((await w.managerA.client.rpc('add_feedback_amendment', { p_feedback_id: fb.id, p_body: 'Also the phone number on the back' })).error).toBeNull();
    expect((await w.approverA.client.rpc('add_feedback_amendment', { p_feedback_id: fb.id, p_body: 'x' })).error?.message).toBe('not_authorised');
    expect((await w.managerB.client.rpc('add_feedback_amendment', { p_feedback_id: fb.id, p_body: 'x' })).error?.message).toBe('not_authorised');
    expect((await service.from('artwork_feedback').select('body').eq('id', fb.id).single()).data!.body).toBe('Please make the logo bigger');
    await service.from('artwork_feedback').update({ status: 'resolved' }).eq('id', fb.id).throwOnError();
    expect((await w.managerA.client.rpc('add_feedback_amendment', { p_feedback_id: fb.id, p_body: 'One more thing' })).error?.message).toBe('feedback_closed');
  });
});
