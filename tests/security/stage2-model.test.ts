/**
 * Stage 2 — Milestone 1: database & project model security tests.
 * Brief §13 and Mood Board Addendum §11, at database / API / storage level.
 * Fictional organisations and people only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { authoriseDownload } from '@/lib/files/download';
import { buildWorld, createUser, service, type World } from './fixtures';

let w: World;
let cat: { print: string; branding: string };
type Client = World['managerA']['client'];

beforeAll(async () => {
  w = await buildWorld();
  const { data } = await service.from('project_categories').select('id, name');
  cat = {
    print: data!.find((c) => c.name === 'Print Design')!.id,
    branding: data!.find((c) => c.name === 'Branding & Identity')!.id,
  };
});

const WRITTEN = 'We need an A5 double-sided flyer for our spring menu launch, warm and friendly.';

async function draft(client: Client, extra: Record<string, unknown> = {}, org = w.orgA.id) {
  const r = await client.from('job_requests').insert({
    organisation_id: org, title: 'Spring flyer', category_id: cat.print, deliverables: 'A5 flyer, print-ready PDF',
    intended_use: 'Handed out in store', description: WRITTEN, idempotency_key: randomUUID(), ...extra,
  }).select().single();
  if (r.error) throw r.error;
  return r.data as { id: string };
}

async function board(client: Client, requestId: string, org = w.orgA.id) {
  const r = await client.from('project_moodboards').insert({ organisation_id: org, job_request_id: requestId }).select().single();
  if (r.error) throw r.error;
  return r.data as { id: string };
}

const link = (client: Client, boardId: string, url = 'https://www.pinterest.com/pin/123/', extra: Record<string, unknown> = {}) =>
  client.from('moodboard_items').insert({
    organisation_id: w.orgA.id, moodboard_id: boardId, item_type: 'external_link', external_url: url, caption: 'Love the colours', ...extra,
  }).select().single();

async function uploadImage(client: Client, target: { p_job_request_id?: string; p_project_id?: string }, name = 'inspo.png') {
  const s = await client.rpc('create_upload_slot', { p_category: 'moodboard_image', p_filename: name, p_size_bytes: 8, ...target });
  if (s.error) throw s.error;
  const slot = s.data[0] as { file_id: string; object_path: string };
  const up = await client.storage.from('quarantine').upload(slot.object_path, new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])]));
  if (up.error) throw up.error;
  await client.rpc('complete_upload', { p_file_id: slot.file_id }).throwOnError();
  return slot;
}

async function outbox(prefix: string) {
  const { data } = await service.from('notification_outbox').select('template, recipient_user_id, payload').like('dedupe_key', `${prefix}%`);
  return data ?? [];
}

// ---------------------------------------------------------------------------
describe('job requests — submission (brief §4, §13)', () => {
  it('validates required fields for a written brief and reports which one is missing', async () => {
    const d = await draft(w.managerA.client, { category_id: null, deliverables: null, intended_use: null, description: 'short' });
    const submit = () => w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id });
    expect((await submit()).error?.message).toBe('request_category_required');
    await w.managerA.client.from('job_requests').update({ category_id: cat.print }).eq('id', d.id).throwOnError();
    expect((await submit()).error?.message).toBe('request_deliverables_required');
    await w.managerA.client.from('job_requests').update({ deliverables: 'Flyer' }).eq('id', d.id).throwOnError();
    expect((await submit()).error?.message).toBe('request_purpose_required');
    await w.managerA.client.from('job_requests').update({ intended_use: 'In store' }).eq('id', d.id).throwOnError();
    expect((await submit()).error?.message).toBe('request_written_brief_required');
  });

  it('submits once (retries are idempotent), snapshots the request, logs it and emails admins immediately', async () => {
    const d = await draft(w.managerA.client);
    const a = await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id });
    const b = await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id });
    expect(a.error).toBeNull();
    expect(b.data.submitted_at).toBe(a.data.submitted_at);
    expect(a.data.submitted_snapshot.request.description).toBe(WRITTEN);
    const mail = await outbox(`job_request:${d.id}:`);
    expect(mail.filter((m) => m.recipient_user_id === w.admin.id).map((m) => m.template)).toEqual(['admin_new_job_request']);
    const { data: ev } = await service.from('activity_events').select('event_type').eq('entity_id', d.id);
    expect(ev!.map((e) => e.event_type)).toContain('job_request.submitted');
  });

  it('a client cannot create or submit a request for another organisation', async () => {
    await expect(draft(w.managerA.client, {}, w.orgB.id)).rejects.toBeTruthy();
    const bravo = await draft(w.managerB.client, {}, w.orgB.id);
    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: bravo.id })).error?.message).toBe('request_not_found');
  });

  it('submitted requests cannot be tampered with by changing request IDs or editing; changes become addenda', async () => {
    const d = await draft(w.managerA.client);
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();
    expect((await w.managerA.client.from('job_requests').update({ title: 'Silently changed' }).eq('id', d.id).select()).data ?? []).toEqual([]);
    expect((await w.managerA.client.from('job_requests').update({ status: 'accepted' } as never).eq('id', d.id)).error).not.toBeNull();
    expect((await w.managerB.client.rpc('add_job_request_reply', { p_job_request_id: d.id, p_message: 'hijack' })).error?.message).toBe('request_not_found');
    expect((await w.managerB.client.from('job_requests').select('id').eq('id', d.id)).data).toEqual([]);
    const reply = await w.managerA.client.rpc('add_job_request_reply', { p_job_request_id: d.id, p_message: 'Please also make an A4 poster.' });
    expect(reply.error).toBeNull();
    const { data: thread } = await w.managerA.client.from('job_request_updates').select('kind, body').eq('job_request_id', d.id);
    expect(thread).toEqual([{ kind: 'client_reply', body: 'Please also make an A4 poster.' }]);
    const { data: req } = await service.from('job_requests').select('title, submitted_snapshot').eq('id', d.id).single();
    expect(req!.title).toBe('Spring flyer');
    expect((req!.submitted_snapshot as { request: { title: string } }).request.title).toBe('Spring flyer');
    expect((await service.from('job_request_updates').update({ body: 'edited' }).eq('job_request_id', d.id)).error).not.toBeNull();
  });

  it('contributors cannot create requests or perform any administrator action', async () => {
    await expect(draft(w.contributorA.client)).rejects.toBeTruthy();
    const d = await draft(w.managerA.client);
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();
    for (const u of [w.contributorA, w.managerA, w.approverA]) {
      expect((await u.client.rpc('accept_job_request', { p_job_request_id: d.id })).error?.message, u.email).toBe('not_authorised');
      expect((await u.client.rpc('decline_job_request', { p_job_request_id: d.id })).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('request_more_information', { p_job_request_id: d.id, p_message: 'more?' })).error?.message).toBe('not_authorised');
    }
  });
});

describe('job requests — administrator processing (brief §5)', () => {
  it('request more information → Awaiting Information, client emailed; client reply → back to Submitted, admin emailed', async () => {
    const d = await draft(w.managerA.client);
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();
    const r = await w.admin.client.rpc('request_more_information', { p_job_request_id: d.id, p_message: 'What size is the store window?' });
    expect(r.data.status).toBe('awaiting_information');
    expect((await outbox(`request_info:${d.id}:`)).map((m) => [m.template, m.recipient_user_id])).toEqual([['client_request_info', w.managerA.id]]);
    const reply = await w.managerA.client.rpc('add_job_request_reply', { p_job_request_id: d.id, p_message: '120 x 80 cm' });
    expect(reply.data.status).toBe('submitted');
    const { data: thread } = await w.managerA.client.from('job_request_updates').select('kind').eq('job_request_id', d.id).order('created_at');
    expect(thread!.map((t) => t.kind)).toEqual(['info_request', 'client_reply']);
  });

  it('accepting twice — even concurrently — creates exactly one project, preserves and links the request', async () => {
    const d = await draft(w.managerA.client);
    const b = await board(w.managerA.client, d.id);
    await link(w.managerA.client, b.id);
    const att = await w.managerA.client.rpc('create_upload_slot', { p_category: 'request_attachment', p_filename: 'logo.ai', p_size_bytes: 5, p_job_request_id: d.id });
    const slot = att.data[0];
    await w.managerA.client.storage.from('quarantine').upload(slot.object_path, new Blob(['%!PS']));
    await w.managerA.client.rpc('complete_upload', { p_file_id: slot.file_id }).throwOnError();
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();

    const accept = () => w.admin.client.rpc('accept_job_request', { p_job_request_id: d.id, p_title: 'Spring flyer 2027', p_priority: 'high' });
    const [x, y, z] = await Promise.all([accept(), accept(), accept()]);
    expect(x.error ?? y.error ?? z.error).toBeNull();
    expect(new Set([x.data, y.data, z.data]).size).toBe(1);
    const projectId = x.data as string;
    const { count } = await service.from('projects').select('*', { count: 'exact', head: true }).eq('source_job_request_id', d.id);
    expect(count).toBe(1);

    const { data: req } = await service.from('job_requests').select('status, project_id, reviewed_by, decided_at, submitted_snapshot').eq('id', d.id).single();
    expect(req).toMatchObject({ status: 'accepted', project_id: projectId, reviewed_by: w.admin.id });
    expect(req!.decided_at).not.toBeNull();
    expect(req!.submitted_snapshot).not.toBeNull();
    const { data: proj } = await service.from('projects').select('status, priority, title, category_id').eq('id', projectId).single();
    expect(proj).toEqual({ status: 'accepted', priority: 'high', title: 'Spring flyer 2027', category_id: cat.print });
    expect((await service.from('project_files').select('project_id').eq('id', slot.file_id).single()).data!.project_id).toBe(projectId);
    expect((await service.from('project_moodboards').select('project_id').eq('id', b.id).single()).data!.project_id).toBe(projectId);

    // Requester gets "accepted"; the other manager gets "project created"; the requester does not get both.
    expect((await outbox(`request_accepted:${d.id}`)).map((m) => m.recipient_user_id)).toEqual([w.managerA.id]);
    const created = (await outbox(`project_created:${projectId}:`)).map((m) => m.recipient_user_id);
    expect(created).toContain(w.approverA.id);
    expect(created).not.toContain(w.managerA.id);
    expect(created).not.toContain(w.contributorA.id); // not assigned to this project
    // Client-visible history.
    const { data: ev } = await w.managerA.client.from('activity_events').select('event_type').eq('project_id', projectId);
    expect(ev!.map((e) => e.event_type)).toEqual(expect.arrayContaining(['project.created', 'job_request.accepted']));
  });

  it('decline records the note, emails the client, and the request cannot then be accepted', async () => {
    const d = await draft(w.managerA.client);
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();
    const r = await w.admin.client.rpc('decline_job_request', { p_job_request_id: d.id, p_note: 'Outside our services' });
    expect(r.data).toMatchObject({ status: 'declined', decision_note: 'Outside our services' });
    expect((await outbox(`request_declined:${d.id}`)).map((m) => m.template)).toEqual(['client_request_declined']);
    expect((await w.admin.client.rpc('accept_job_request', { p_job_request_id: d.id })).error?.message).toBe('request_not_open');
  });
});

// ---------------------------------------------------------------------------
describe('projects (brief §3, §6)', () => {
  it('admin-created projects announce themselves to the right clients only', async () => {
    const p = await w.admin.client.from('projects').insert({
      organisation_id: w.orgA.id, title: 'Loyalty card', category_id: cat.print, priority: 'normal', status: 'new_request',
    }).select().single();
    expect(p.error).toBeNull();
    const recipients = (await outbox(`project_created:${p.data!.id}:`)).map((m) => m.recipient_user_id);
    expect(recipients.sort()).toEqual([w.managerA.id, w.approverA.id].sort());
    expect((await w.managerB.client.from('projects').select('id').eq('id', p.data!.id)).data).toEqual([]);
  });

  it('Stage 3: proof-review statuses are selectable again; the retired status stays refused', async () => {
    expect((await w.admin.client.from('projects').update({ status: 'awaiting_review' as never }).eq('id', w.projA2.id)).error?.message).toMatch(/status_retired/);
    for (const s of ['awaiting_client_review', 'changes_requested', 'awaiting_final_approval', 'approved', 'awaiting_information', 'accepted', 'in_progress', 'on_hold', 'completed', 'declined']) {
      expect((await w.admin.client.from('projects').update({ status: s as never }).eq('id', w.projA2.id)).error, s).toBeNull();
    }
    // Clients still cannot change project status at all.
    expect((await w.managerA.client.from('projects').update({ status: 'approved' }).eq('id', w.projA2.id).select()).data ?? []).toEqual([]);
  });

  it('archiving stamps the date; reopening clears it', async () => {
    const a = await w.admin.client.from('projects').update({ status: 'archived' }).eq('id', w.projA2.id).select('archived_at').single();
    expect(a.data!.archived_at).not.toBeNull();
    const b = await w.admin.client.from('projects').update({ status: 'in_progress' }).eq('id', w.projA2.id).select('archived_at').single();
    expect(b.data!.archived_at).toBeNull();
  });

  it('clients cannot edit projects or categories; categories are readable', async () => {
    expect((await w.managerA.client.from('projects').update({ priority: 'urgent' }).eq('id', w.projA1.id).select()).data ?? []).toEqual([]);
    expect((await w.managerA.client.from('project_categories').insert({ name: 'Rogue' })).error).not.toBeNull();
    expect(((await w.managerA.client.from('project_categories').select('name')).data ?? []).length).toBeGreaterThanOrEqual(8);
  });

  it('internal project notes cannot be retrieved by any client', async () => {
    await w.admin.client.from('internal_notes').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, body: 'Quote was tight' }).throwOnError();
    for (const u of [w.managerA, w.contributorA, w.approverA, w.managerB]) {
      expect((await u.client.from('internal_notes').select('*').eq('project_id', w.projA1.id)).data).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------
describe('mood boards (addendum)', () => {
  it('a visual-only brief needs at least one inspiration item but no long written description', async () => {
    const d = await draft(w.managerA.client, { briefing_method: 'moodboard', description: null });
    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id })).error?.message).toBe('request_moodboard_item_required');
    const b = await board(w.managerA.client, d.id);
    expect((await link(w.managerA.client, b.id)).error).toBeNull();
    const s = await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id });
    expect(s.error).toBeNull();
    expect(s.data.submitted_snapshot.moodboard.items).toHaveLength(1);
    expect((await outbox(`job_request:${d.id}:`))[0].payload).toMatchObject({ briefing_method: 'moodboard', moodboard_items: 1 });
  });

  it('"both" needs a written description and an item; written-only still works without a board', async () => {
    const both = await draft(w.managerA.client, { briefing_method: 'both' });
    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: both.id })).error?.message).toBe('request_moodboard_item_required');
    const written = await draft(w.managerA.client, { briefing_method: 'written' });
    expect((await w.managerA.client.rpc('submit_job_request', { p_job_request_id: written.id })).error).toBeNull();
  });

  it('only safe http(s) links are accepted', async () => {
    const b = await board(w.managerA.client, (await draft(w.managerA.client)).id);
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://x.example/a.png', 'https://x.example/"><script>', 'notaurl']) {
      expect((await link(w.managerA.client, b.id, bad)).error, bad).not.toBeNull();
    }
    expect((await link(w.managerA.client, b.id, 'https://www.behance.net/gallery/1/Example')).error).toBeNull();
  });

  it('images must be JPG/PNG/WEBP and owned by the person adding them', async () => {
    const d = await draft(w.managerA.client);
    const b = await board(w.managerA.client, d.id);
    expect((await w.managerA.client.rpc('create_upload_slot', { p_category: 'moodboard_image', p_filename: 'logo.svg', p_size_bytes: 5, p_job_request_id: d.id })).error?.message)
      .toBe('upload_type_not_allowed');
    const img = await uploadImage(w.managerA.client, { p_job_request_id: d.id });
    expect((await w.managerA.client.from('moodboard_items').insert({ organisation_id: w.orgA.id, moodboard_id: b.id, item_type: 'uploaded_image', project_file_id: img.file_id })).error).toBeNull();
    // Another user's image cannot be attached to your board.
    const other = await draft(w.approverA.client);
    const otherImg = await uploadImage(w.approverA.client, { p_job_request_id: other.id });
    expect((await w.managerA.client.from('moodboard_items').insert({ organisation_id: w.orgA.id, moodboard_id: b.id, item_type: 'uploaded_image', project_file_id: otherImg.file_id })).error).not.toBeNull();
  });

  it('reordering works through the accessible reorder function', async () => {
    const b = await board(w.managerA.client, (await draft(w.managerA.client)).id);
    const i1 = (await link(w.managerA.client, b.id, 'https://a.example/1')).data!.id;
    const i2 = (await link(w.managerA.client, b.id, 'https://a.example/2')).data!.id;
    const i3 = (await link(w.managerA.client, b.id, 'https://a.example/3')).data!.id;
    await w.managerA.client.rpc('reorder_moodboard_items', { p_moodboard_id: b.id, p_item_ids: [i3, i1, i2] }).throwOnError();
    const { data } = await w.managerA.client.from('moodboard_items').select('id').eq('moodboard_id', b.id).order('sort_order');
    expect(data!.map((r) => r.id)).toEqual([i3, i1, i2]);
    expect((await w.managerB.client.rpc('reorder_moodboard_items', { p_moodboard_id: b.id, p_item_ids: [i1, i2, i3] })).error?.message).toBe('not_authorised');
  });

  it('another organisation can never see a board, its items, revisions or images', async () => {
    const d = await draft(w.managerA.client);
    const b = await board(w.managerA.client, d.id);
    const img = await uploadImage(w.managerA.client, { p_job_request_id: d.id });
    await w.managerA.client.from('moodboard_items').insert({ organisation_id: w.orgA.id, moodboard_id: b.id, item_type: 'uploaded_image', project_file_id: img.file_id }).throwOnError();
    for (const u of [w.managerB, w.contributorA]) {
      expect((await u.client.from('project_moodboards').select('id').eq('id', b.id)).data, u.email).toEqual([]);
      expect((await u.client.from('moodboard_items').select('id').eq('moodboard_id', b.id)).data).toEqual([]);
      expect((await u.client.from('project_files').select('id').eq('id', img.file_id)).data).toEqual([]);
      expect((await u.client.from('moodboard_items').insert({ organisation_id: w.orgA.id, moodboard_id: b.id, item_type: 'external_link', external_url: 'https://x.example' })).error).not.toBeNull();
    }
    expect((await authoriseDownload(w.managerB.client, service, img.file_id)).ok).toBe(false);
  });

  it('after submission: no silent overwrite — snapshot kept, removals are soft, changes recorded and notified', async () => {
    const d = await draft(w.managerA.client, { briefing_method: 'moodboard', description: null });
    const b = await board(w.managerA.client, d.id);
    const first = (await link(w.managerA.client, b.id, 'https://a.example/original', { caption: 'Original idea' })).data!;
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();

    expect((await w.managerA.client.rpc('submit_moodboard_changes', { p_moodboard_id: b.id })).error?.message).toBe('moodboard_no_changes');
    expect((await w.managerA.client.from('moodboard_items').delete().eq('id', first.id)).error?.message).toBe('moodboard_submitted_use_remove');
    await w.managerA.client.from('moodboard_items').update({ removed_at: new Date().toISOString() }).eq('id', first.id).throwOnError();
    await link(w.managerA.client, b.id, 'https://a.example/new', { caption: 'New direction' });

    const rev = await w.managerA.client.rpc('submit_moodboard_changes', { p_moodboard_id: b.id, p_summary: 'Swapped to a calmer palette' });
    expect(rev.error).toBeNull();
    const { data: revision } = await w.managerA.client.from('moodboard_revisions').select('summary, snapshot').eq('id', rev.data).single();
    expect(revision!.summary).toBe('Swapped to a calmer palette');
    expect((revision!.snapshot as { items: unknown[] }).items).toHaveLength(2); // includes the removed item, marked removed
    const { data: req } = await service.from('job_requests').select('submitted_snapshot').eq('id', d.id).single();
    expect((req!.submitted_snapshot as { moodboard: { items: { caption: string }[] } }).moodboard.items.map((i) => i.caption)).toEqual(['Original idea']);
    expect((await outbox(`moodboard:${rev.data}:`)).map((m) => m.template)).toContain('admin_moodboard_changed');
    const { data: thread } = await service.from('job_request_updates').select('kind').eq('job_request_id', d.id);
    expect(thread!.map((t) => t.kind)).toContain('moodboard_revision');
    // A mood board change never alters any status.
    expect((await service.from('job_requests').select('status').eq('id', d.id).single()).data!.status).toBe('submitted');
  });

  it('the board stays linked to the project after acceptance and project members can view and add to it', async () => {
    const d = await draft(w.managerA.client, { briefing_method: 'both' });
    const b = await board(w.managerA.client, d.id);
    await link(w.managerA.client, b.id);
    await w.managerA.client.rpc('submit_job_request', { p_job_request_id: d.id }).throwOnError();
    const projectId = (await w.admin.client.rpc('accept_job_request', { p_job_request_id: d.id })).data as string;
    await w.admin.client.from('project_memberships').insert({ project_id: projectId, organisation_id: w.orgA.id, user_id: w.contributorA.id }).throwOnError();
    const seen = await w.contributorA.client.from('project_moodboards').select('id, project_id, job_request_id').eq('project_id', projectId);
    expect(seen.data).toEqual([{ id: b.id, project_id: projectId, job_request_id: d.id }]);
    expect((await link(w.contributorA.client, b.id, 'https://a.example/contributor')).error).toBeNull();
    expect((await w.managerB.client.from('project_moodboards').select('id').eq('project_id', projectId)).data).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('files — categories, visibility, failures (brief §9, §10, §13)', () => {
  async function adminFile(category: string, visible: boolean, name = 'doc.pdf') {
    const s = await w.admin.client.rpc('create_upload_slot', { p_category: category, p_filename: name, p_size_bytes: 9, p_project_id: w.projA1.id, p_client_visible: visible });
    if (s.error) throw s.error;
    const slot = s.data[0];
    // Simulate a clean scan + release (the worker itself is tested in Milestone 4).
    await service.storage.from('project-files').upload(slot.object_path, new Blob(['%PDF test']), { upsert: true });
    await service.from('project_files').update({ status: 'quarantined', upload_completed_at: new Date().toISOString() }).eq('id', slot.file_id);
    await service.rpc('record_scan_result', { p_file_id: slot.file_id, p_result: 'clean', p_sha256: 'a'.repeat(64) }).throwOnError();
    return slot.file_id as string;
  }

  it('clients cannot upload into unauthorised projects or create Red Cherry-only categories', async () => {
    const slot = (args: Record<string, unknown>, c: Client = w.managerA.client) =>
      c.rpc('create_upload_slot', { p_category: 'source', p_filename: 'a.pdf', p_size_bytes: 5, p_project_id: w.projA1.id, ...args });
    expect((await slot({ p_project_id: w.projB1.id })).error?.message).toBe('not_authorised');
    expect((await slot({ p_project_id: w.projA2.id }, w.contributorA.client)).error?.message).toBe('not_authorised');
    for (const c of ['working_file', 'client_document', 'deliverable', 'proof']) {
      expect((await slot({ p_category: c })).error?.message, c).toBe('upload_category_not_allowed');
    }
    // Stage 3: clients may attach feedback files (annotated PDFs, screenshots).
    expect((await slot({ p_category: 'feedback' })).error).toBeNull();
  });

  it('unsupported and oversized files are rejected', async () => {
    const r = (name: string, size: number) => w.managerA.client.rpc('create_upload_slot', { p_category: 'source', p_filename: name, p_size_bytes: size, p_project_id: w.projA1.id });
    expect((await r('setup.exe', 5)).error?.message).toBe('upload_type_not_allowed');
    expect((await r('page.html', 5)).error?.message).toBe('upload_type_not_allowed');
    expect((await r('big.pdf', 52_428_801)).error?.message).toBe('upload_too_large');
    expect((await r('empty.pdf', 0)).error?.message).toBe('upload_too_large');
  });

  it('administrators upload into their own quarantine slot like everyone else (then the scanner releases it)', async () => {
    const s = await w.admin.client.rpc('create_upload_slot', { p_category: 'client_document', p_filename: 'proof-pack.pdf', p_size_bytes: 9, p_project_id: w.projA1.id });
    expect(s.error).toBeNull();
    const up = await w.admin.client.storage.from('quarantine').upload(s.data[0].object_path, new Blob(['%PDF test']));
    expect(up.error).toBeNull();
    expect((await w.admin.client.rpc('complete_upload', { p_file_id: s.data[0].file_id })).data).toMatchObject({ status: 'quarantined' });
    // …but never straight into the released bucket, and never into someone else's slot.
    expect((await w.admin.client.storage.from('project-files').upload(`${w.orgA.id}/${randomUUID()}/x.pdf`, new Blob(['x']))).error).not.toBeNull();
    const clientSlot = (await w.managerA.client.rpc('create_upload_slot', { p_category: 'source', p_filename: 'c.pdf', p_size_bytes: 1, p_project_id: w.projA1.id })).data[0];
    expect((await w.admin.client.storage.from('quarantine').upload(clientSlot.object_path, new Blob(['x']))).error).not.toBeNull();
  });

  it('Red Cherry working files are always internal and can never be shared', async () => {
    const id = await adminFile('working_file', true, 'master.psd');
    expect((await service.from('project_files').select('client_visible').eq('id', id).single()).data!.client_visible).toBe(false);
    expect((await w.admin.client.rpc('set_file_visibility', { p_file_id: id, p_client_visible: true })).error?.message).toBe('working_files_are_internal');
    expect((await w.managerA.client.from('project_files').select('id').eq('id', id)).data).toEqual([]);
    expect((await authoriseDownload(w.managerA.client, service, id)).ok).toBe(false);
  });

  it('visibility changes require an administrator; sharing a client document notifies the project team', async () => {
    const id = await adminFile('client_document', false, 'style-guide.pdf');
    expect((await authoriseDownload(w.managerA.client, service, id)).ok).toBe(false);
    expect((await w.managerA.client.rpc('set_file_visibility', { p_file_id: id, p_client_visible: true })).error?.message).toBe('not_authorised');
    await w.admin.client.rpc('set_file_visibility', { p_file_id: id, p_client_visible: true }).throwOnError();
    expect((await authoriseDownload(w.managerA.client, service, id)).ok).toBe(true);
    expect((await outbox(`docs:${id}:`)).map((m) => m.recipient_user_id)).toEqual(expect.arrayContaining([w.managerA.id, w.contributorA.id]));
    await w.admin.client.rpc('set_file_visibility', { p_file_id: id, p_client_visible: false }).throwOnError();
    expect((await authoriseDownload(w.managerA.client, service, id)).ok).toBe(false);
    expect((await w.managerA.client.from('project_files').update({ client_visible: true }).eq('id', id)).error).not.toBeNull();
  });

  it('failed or abandoned uploads never become valid downloadable records and are cleaned up', async () => {
    const s = (await w.managerA.client.rpc('create_upload_slot', { p_category: 'source', p_filename: 'lost.pdf', p_size_bytes: 5, p_project_id: w.projA1.id })).data[0];
    expect((await w.managerA.client.rpc('complete_upload', { p_file_id: s.file_id })).error?.message).toBe('upload_not_received');
    expect((await authoriseDownload(w.managerA.client, service, s.file_id)).ok).toBe(false);
    expect((await w.approverA.client.from('project_files').select('id').eq('id', s.file_id)).data).toEqual([]);
    const cleaned = await service.rpc('cleanup_abandoned_uploads', { p_older_than: '0 seconds' });
    expect((cleaned.data as { object_path: string }[]).map((c) => c.object_path)).toContain(s.object_path);
    expect((await service.from('project_files').select('status').eq('id', s.file_id).single()).data!.status).toBe('deleted');
  });

  it('only the uploader (before release) or an administrator can remove a file', async () => {
    const s = (await w.managerA.client.rpc('create_upload_slot', { p_category: 'source', p_filename: 'oops.pdf', p_size_bytes: 5, p_project_id: w.projA1.id })).data[0];
    expect((await w.approverA.client.rpc('remove_file', { p_file_id: s.file_id })).error?.message).toBe('not_authorised');
    expect((await w.managerA.client.rpc('remove_file', { p_file_id: s.file_id })).error).toBeNull();
    const released = await adminFile('client_document', true, 'released.pdf');
    expect((await w.managerA.client.rpc('remove_file', { p_file_id: released })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('remove_file', { p_file_id: released })).error).toBeNull();
  });

  it('downloads are audited (visible to administrators only) and refused when not authorised', async () => {
    const id = await adminFile('client_document', true, 'audited.pdf');
    expect((await w.managerA.client.rpc('record_file_download', { p_file_id: id })).data).toBe(true);
    expect((await w.managerB.client.rpc('record_file_download', { p_file_id: id })).data).toBe(false);
    const { data } = await w.admin.client.from('activity_events').select('actor_id').eq('entity_id', id).eq('event_type', 'file.downloaded');
    expect(data!.map((e) => e.actor_id)).toEqual([w.managerA.id]);
    expect((await w.managerA.client.from('activity_events').select('id').eq('entity_id', id).eq('event_type', 'file.downloaded')).data).toEqual([]);
  });

  it('account deactivation removes new upload and download access', async () => {
    const u = await createUser('leaver-s2');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    const id = await adminFile('client_document', true, 'before-leaving.pdf');
    expect((await authoriseDownload(u.client, service, id)).ok).toBe(true);
    await w.admin.client.from('profiles').update({ status: 'deactivated' }).eq('id', u.id).throwOnError();
    expect((await authoriseDownload(u.client, service, id)).ok).toBe(false);
    expect((await u.client.rpc('create_upload_slot', { p_category: 'source', p_filename: 'a.pdf', p_size_bytes: 5, p_project_id: w.projA1.id })).error?.message).toBe('not_authorised');
  });

  it('scanner functions are service-role only', async () => {
    for (const c of [w.managerA.client, w.admin.client]) {
      expect((await c.rpc('claim_files_for_scan', { p_limit: 1 })).error).not.toBeNull();
      expect((await c.rpc('record_scan_result', { p_file_id: randomUUID(), p_result: 'clean' })).error).not.toBeNull();
      expect((await c.rpc('cleanup_abandoned_uploads', {})).error).not.toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
describe('project discussion (brief §8)', () => {
  it('client messages alert administrators immediately; admin messages do not', async () => {
    const c = await w.contributorA.client.from('project_messages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, body: 'Can we see a blue version?', idempotency_key: randomUUID() }).select().single();
    expect((await outbox(`message:${c.data!.id}:`)).map((m) => m.template)).toContain('admin_client_message');
    const a = await w.admin.client.from('project_messages').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, body: 'Yes — tomorrow.', idempotency_key: randomUUID() }).select().single();
    expect(await outbox(`message:${a.data!.id}:`)).toEqual([]);
    expect((await w.managerB.client.from('project_messages').select('id').eq('project_id', w.projA1.id)).data).toEqual([]);
    expect((await w.contributorA.client.from('project_messages').insert({ organisation_id: w.orgA.id, project_id: w.projA2.id, body: 'x', idempotency_key: randomUUID() })).error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
describe('resumable uploads (brief §9: retry / recovery for interrupted uploads)', () => {
  it('an upload interrupted after the first chunk resumes from where it stopped', async () => {
    const tus = await import('tus-js-client');
    const { SUPABASE_URL, PUBLISHABLE_KEY } = await import('./fixtures');
    const size = 13 * 1024 * 1024; // three 6 MB chunks
    const bytes = new Uint8Array(size).map((_, i) => i % 251);
    const slot = (await w.managerA.client.rpc('create_upload_slot', { p_category: 'source', p_filename: 'big-artwork.zip', p_size_bytes: size, p_project_id: w.projA1.id })).data[0];
    const { data: sess } = await w.managerA.client.auth.getSession();
    const options = {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${sess.session!.access_token}`, apikey: PUBLISHABLE_KEY, 'x-upsert': 'false' },
      chunkSize: 6 * 1024 * 1024,
      metadata: { bucketName: 'quarantine', objectName: slot.object_path, contentType: 'application/zip', cacheControl: '3600' },
      retryDelays: [0],
    };

    // 1st attempt: stop ("lose the connection") after the first chunk.
    const uploadUrl = await new Promise<string>((resolve, reject) => {
      const u = new tus.Upload(Buffer.from(bytes), {
        ...options,
        onChunkComplete: (_c: number, accepted: number) => { if (accepted >= 6 * 1024 * 1024) { void u.abort(); resolve(u.url!); } },
        onError: reject,
      });
      u.start();
    });
    expect((await w.managerA.client.rpc('complete_upload', { p_file_id: slot.file_id })).error?.message).toBe('upload_not_received');

    // 2nd attempt: resume the same upload URL; only the remainder is sent.
    let resumedFrom = -1;
    await new Promise<void>((resolve, reject) => {
      const u = new tus.Upload(Buffer.from(bytes), {
        ...options, uploadUrl,
        onProgress: (sent: number) => { if (resumedFrom < 0) resumedFrom = sent; },
        onSuccess: () => resolve(), onError: reject,
      });
      u.start();
    });
    expect(resumedFrom).toBeGreaterThanOrEqual(6 * 1024 * 1024);
    const done = await w.managerA.client.rpc('complete_upload', { p_file_id: slot.file_id });
    expect(done.data).toMatchObject({ status: 'quarantined', size_bytes: size });
    const { data: blob } = await service.storage.from('quarantine').download(slot.object_path);
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(bytes);
  }, 120_000);
});
