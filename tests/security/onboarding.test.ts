/**
 * Enhancement E4b — onboarding checklists. Private to the client and Red
 * Cherry, never blocking, uploads land in the Brand Hub. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
let template: string;
let onboarding: string;
type Task = { id: string; kind: string; required: boolean; title: string; brand_section: string | null };
let tasks: Task[];

beforeAll(async () => {
  w = await buildWorld();
  const a = w.admin.client;
  template = (await a.from('onboarding_templates').insert({ name: `Welcome ${randomUUID().slice(0, 6)}` }).select('id').single().throwOnError()).data!.id;
  await a.from('onboarding_template_items').insert([
    { template_id: template, sort_order: 1, title: 'Upload your logo', kind: 'upload', required: true, brand_section: 'logo' },
    { template_id: template, sort_order: 2, title: 'Billing contact', kind: 'task', required: true },
    { template_id: template, sort_order: 3, title: 'Read the guide', kind: 'confirm', required: false },
  ]).throwOnError();
  onboarding = ((await a.rpc('assign_onboarding', { p_organisation_id: w.orgA.id, p_template_id: template })).data as { id: string }).id;
  tasks = (await service.from('organisation_onboarding_tasks').select('id, kind, required, title, brand_section').eq('onboarding_id', onboarding).order('sort_order')).data! as Task[];
}, 60_000);

const update = (c: World['admin']['client'], task: string, status: string, extra: Record<string, unknown> = {}) =>
  c.rpc('update_onboarding_task', { p_task_id: task, p_status: status, ...extra });

describe('onboarding checklists', () => {
  it('only Red Cherry manages templates and assigns checklists; one open checklist per client; managers are emailed', async () => {
    for (const c of [w.managerA.client, w.contributorA.client]) {
      expect((await c.from('onboarding_templates').insert({ name: 'Sneaky' })).error).not.toBeNull();
      expect((await c.from('onboarding_templates').select('id')).data).toEqual([]);
      expect((await c.rpc('assign_onboarding', { p_organisation_id: w.orgA.id, p_template_id: template })).error?.message).toBe('not_authorised');
    }
    expect((await w.admin.client.rpc('assign_onboarding', { p_organisation_id: w.orgA.id, p_template_id: template })).error?.message).toBe('onboarding_already_open');
    const mail = (await service.from('notification_outbox').select('recipient_user_id').eq('template', 'client_onboarding_assigned').like('dedupe_key', `onboarding:${onboarding}%`)).data!;
    expect(mail.map((m) => m.recipient_user_id)).toContain(w.managerA.id);
    expect(mail.map((m) => m.recipient_user_id)).not.toContain(w.contributorA.id);
    // Snapshot: editing the template later does not change the client's tasks.
    await w.admin.client.from('onboarding_template_items').update({ title: 'Changed later' }).eq('template_id', template).eq('sort_order', 2).throwOnError();
    expect((await service.from('organisation_onboarding_tasks').select('title').eq('id', tasks[1].id).single()).data!.title).toBe('Billing contact');
  });

  it('is private to the organisation', async () => {
    expect((await w.managerA.client.from('organisation_onboarding_tasks').select('id').eq('onboarding_id', onboarding)).data!.length).toBe(3);
    expect((await w.contributorA.client.from('organisation_onboarding_tasks').select('id').eq('onboarding_id', onboarding)).data!.length).toBe(3);
    for (const c of [w.managerB.client, w.approverB.client]) {
      expect((await c.from('organisation_onboarding').select('id').eq('id', onboarding)).data).toEqual([]);
      expect((await c.from('organisation_onboarding_tasks').select('id').eq('onboarding_id', onboarding)).data).toEqual([]);
      expect((await update(c, tasks[1].id, 'done')).error?.message).toBe('not_found');
    }
    expect((await anonClient().rpc('update_onboarding_task', { p_task_id: tasks[1].id, p_status: 'done' })).error).not.toBeNull();
    expect((await w.managerA.client.from('organisation_onboarding_tasks').update({ status: 'done' }).eq('id', tasks[1].id).select()).data ?? []).toEqual([]);
  });

  it('contributors can read but not tick; required items cannot be skipped; uploads must be a Brand Hub asset of the same client', async () => {
    expect((await update(w.contributorA.client, tasks[1].id, 'done')).error?.message).toBe('not_authorised');
    expect((await update(w.managerA.client, tasks[1].id, 'skipped')).error?.message).toBe('required_task');
    expect((await update(w.managerA.client, tasks[0].id, 'done')).error?.message).toBe('upload_required');
    const otherAsset = await brandAsset(w.orgB.id, w.managerB.client);
    expect((await update(w.managerA.client, tasks[0].id, 'done', { p_brand_asset_id: otherAsset })).error?.message).toBe('invalid_brand_asset');
  });

  it('the upload lands in the Brand Hub (awaiting Red Cherry check); completing everything notifies Red Cherry once', async () => {
    const asset = await brandAsset(w.orgA.id, w.managerA.client);
    expect((await service.from('brand_assets').select('status, section').eq('id', asset).single()).data).toEqual({ status: 'pending_verification', section: 'logo' });
    await update(w.managerA.client, tasks[0].id, 'done', { p_brand_asset_id: asset }).throwOnError();
    await update(w.managerA.client, tasks[1].id, 'done', { p_note: 'Accounts: accounts@tui.example' }).throwOnError();
    expect((await service.from('organisation_onboarding').select('completed_at').eq('id', onboarding).single()).data!.completed_at).toBeNull();
    await update(w.managerA.client, tasks[2].id, 'skipped').throwOnError();          // optional
    expect((await service.from('organisation_onboarding').select('completed_at').eq('id', onboarding).single()).data!.completed_at).not.toBeNull();
    await update(w.managerA.client, tasks[2].id, 'open').throwOnError();             // reopening un-completes
    expect((await service.from('organisation_onboarding').select('completed_at').eq('id', onboarding).single()).data!.completed_at).toBeNull();
    await update(w.admin.client, tasks[2].id, 'done').throwOnError();                // Red Cherry can tick on the client's behalf
    const mail = (await service.from('notification_outbox').select('id').eq('template', 'admin_onboarding_completed').like('dedupe_key', `onboarding-done:${onboarding}%`)).data!;
    const admins = (await service.from('profiles').select('id').eq('is_admin', true).eq('status', 'active')).data!;
    expect(mail.length).toBe(admins.length);                                         // once per administrator, not per completion
  });

  it('never blocks job requests, even with required items open', async () => {
    const t2 = (await w.admin.client.from('onboarding_templates').insert({ name: `Second ${randomUUID().slice(0, 6)}` }).select('id').single().throwOnError()).data!.id;
    await w.admin.client.from('onboarding_template_items').insert({ template_id: t2, title: 'Required thing', kind: 'task', required: true }).throwOnError();
    await w.admin.client.rpc('assign_onboarding', { p_organisation_id: w.orgB.id, p_template_id: t2 }).throwOnError();
    const categoryId = (await service.from('project_categories').select('id').eq('name', 'Other').single()).data!.id; // General brief: no extra required questions
    const draft = await w.managerB.client.from('job_requests').insert({
      organisation_id: w.orgB.id, title: 'Open day flyer', idempotency_key: randomUUID(), category_id: categoryId,
      deliverables: 'A5 flyer', intended_use: 'Reception desk', description: 'A friendly flyer for a fictional open day, with times and a map.',
    }).select('id').single();
    expect(draft.error).toBeNull();
    expect((await w.managerB.client.rpc('submit_job_request', { p_job_request_id: draft.data!.id })).error).toBeNull();
    expect((await service.from('organisation_onboarding_tasks').select('status').eq('organisation_id', w.orgB.id)).data!.every((t) => t.status === 'open')).toBe(true);
  });
});

async function brandAsset(org: string, client: World['admin']['client']) {
  const profile = (await service.from('brand_profiles').select('id').eq('organisation_id', org).is('archived_at', null).order('is_default', { ascending: false }).limit(1).single()).data
    ?? (await service.from('brand_profiles').insert({ organisation_id: org, name: 'Main', is_default: true }).select('id').single()).data!;
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: org, uploaded_by: (await client.auth.getUser()).data.user!.id, category: 'brand_asset', bucket: 'project-files', brand_profile_id: profile!.id,
    object_path: `${org}/${id}/logo.png`, original_filename: 'logo.png', size_bytes: 100, status: 'available', scan_status: 'clean', sha256: 'f'.repeat(64),
  }).throwOnError();
  const r = await client.rpc('add_brand_asset', { p_brand_profile_id: profile!.id, p_section: 'logo', p_title: 'Logo', p_file_id: id });
  if (r.error) throw r.error;
  return (r.data as { id: string }).id;
}
