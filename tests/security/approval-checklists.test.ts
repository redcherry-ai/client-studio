/**
 * Enhancement E3a — approval checklists. Database / API level. Fictional data only.
 * Required items cannot be bypassed through the API; responses are stored
 * atomically with the approval; a version's checklist never changes after it
 * is published, whatever later happens to the template.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];
let clientList: string;
let internalList: string;

async function checklist(audience: 'client' | 'internal', items: Array<Record<string, unknown>>) {
  const a = w.admin.client;
  const t = (await a.from('approval_checklist_templates').insert({ name: `Test ${audience} ${randomUUID().slice(0, 6)}`, audience }).select('id').single().throwOnError()).data!;
  await a.from('approval_checklist_items').insert(items.map((i, n) => ({ template_id: t.id, sort_order: n, required: true, allow_na: false, na_reason_required: false, notes: null, ...i }))).throwOnError();
  await a.rpc('publish_approval_checklist', { p_template_id: t.id }).throwOnError();
  return t.id;
}
async function proofFile(project = w.projA1.id, org = w.orgA.id) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${org}/${id}/p.pdf`, original_filename: `label-${id.slice(0, 4)}.pdf`, size_bytes: 10, status: 'available', scan_status: 'clean', sha256: 'e'.repeat(64),
  }).throwOnError();
  return id;
}
async function newPackage(o: { client?: string | null; internal?: string | null; project?: string } = {}) {
  const pkg = (await w.admin.client.rpc('create_proof_package', { p_project_id: o.project ?? w.projA1.id, p_title: 'Label', p_proof_type: 'artwork' })).data as { id: string };
  await w.admin.client.from('proof_packages').update({ client_checklist_template_id: o.client ?? null, internal_checklist_template_id: o.internal ?? null }).eq('id', pkg.id).throwOnError();
  return pkg.id;
}
async function publish(pkg: string, project = w.projA1.id) {
  const a = w.admin.client;
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg })).data as { id: string };
  await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile(project) }).throwOnError();
  await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
  return (await service.from('artwork_versions').select('id, client_checklist_version_id, internal_checklist_version_id').eq('id', v.id).single()).data!;
}
const approve = (c: Client, version: string, checklist?: unknown) => c.rpc('approve_artwork', {
  p_artwork_version_id: version, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(), p_checklist: checklist as never,
});
const internal = (c: Client, version: string, checklist?: unknown) => c.rpc('approve_internally', {
  p_artwork_version_id: version, p_declaration_version: 'internal-v1', p_confirmed: true, p_idempotency_key: randomUUID(), p_checklist: checklist as never,
});
const full = { item_1: { value: 'checked' }, item_2: { value: 'na', reason: 'No barcode on this label' }, item_3: { value: 'checked' } };

beforeAll(async () => {
  w = await buildWorld();
  await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id).throwOnError();
  clientList = await checklist('client', [
    { label: 'Product name is correct' },
    { label: 'Barcode checked', allow_na: true, na_reason_required: true },
    { label: 'Spelling checked' },
    { label: 'Nice to have', required: false },
  ]);
  internalList = await checklist('internal', [{ label: 'Bleed and safe area checked' }, { label: 'Fonts outlined', allow_na: true }]);
});

describe('checklist templates are Red Cherry-only', () => {
  it('clients and anonymous users cannot read, create or publish checklists or category defaults', async () => {
    for (const c of [w.managerA.client, w.approverA.client, w.managerB.client, anonClient()]) {
      expect((await c.from('approval_checklist_templates').select('id').eq('id', clientList)).data ?? []).toHaveLength(0);
      expect((await c.from('approval_checklist_items').select('id').eq('template_id', clientList)).data ?? []).toHaveLength(0);
      expect((await c.from('approval_checklist_category_defaults').select('category_id')).data ?? []).toHaveLength(0);
      expect((await c.from('approval_checklist_templates').insert({ name: 'Sneaky', audience: 'client' })).error).not.toBeNull();
      expect((await c.rpc('publish_approval_checklist', { p_template_id: clientList })).error).not.toBeNull();
      expect((await c.rpc('set_approval_checklist_archived', { p_template_id: clientList, p_archived: true })).error).not.toBeNull();
    }
    expect((await service.from('approval_checklist_templates').select('status').eq('id', clientList).single()).data!.status).toBe('published');
  });

  it('a client cannot change which checklist a proof uses', async () => {
    const pkg = await newPackage({ client: clientList });
    await w.managerA.client.from('proof_packages').update({ client_checklist_template_id: null }).eq('id', pkg);
    expect((await service.from('proof_packages').select('client_checklist_template_id').eq('id', pkg).single()).data!.client_checklist_template_id).toBe(clientList);
  });

  it('published checklist versions are append-only; a checklist with no items cannot be published', async () => {
    const v = (await service.from('approval_checklist_versions').select('id').eq('template_id', clientList).limit(1).single()).data!;
    expect((await service.from('approval_checklist_versions').update({ name: 'Changed' }).eq('id', v.id)).error).not.toBeNull();
    expect((await service.from('approval_checklist_versions').delete().eq('id', v.id)).error).not.toBeNull();
    const empty = (await w.admin.client.from('approval_checklist_templates').insert({ name: 'Empty list', audience: 'client' }).select('id').single()).data!;
    expect((await w.admin.client.rpc('publish_approval_checklist', { p_template_id: empty.id })).error?.message).toBe('checklist_has_no_items');
  });
});

describe('checklists are frozen on each version at publish', () => {
  it('later template edits do not change a published version; the next version gets the new checklist', async () => {
    const tpl = await checklist('client', [{ label: 'Colour approved' }]);
    const pkg = await newPackage({ client: tpl });
    const v1 = await publish(pkg);
    expect(v1.client_checklist_version_id).not.toBeNull();
    const before = (await service.from('approval_checklist_versions').select('items').eq('id', v1.client_checklist_version_id!).single()).data!.items;
    await w.admin.client.from('approval_checklist_items').update({ label: 'Colour approved by the owner' }).eq('template_id', tpl).throwOnError();
    await w.admin.client.rpc('publish_approval_checklist', { p_template_id: tpl }).throwOnError();
    const after = (await service.from('approval_checklist_versions').select('items').eq('id', v1.client_checklist_version_id!).single()).data!.items;
    expect(after).toEqual(before);
    const v2 = await publish(pkg);
    expect(v2.client_checklist_version_id).not.toBe(v1.client_checklist_version_id);
    const items = (await service.from('approval_checklist_versions').select('items').eq('id', v2.client_checklist_version_id!).single()).data!.items as Array<{ label: string }>;
    expect(items[0].label).toBe('Colour approved by the owner');
  });

  it('nobody can swap the checklist on a published version', async () => {
    const pkg = await newPackage({ client: clientList });
    const v = await publish(pkg);
    const other = (await service.from('approval_checklist_versions').select('id').neq('id', v.client_checklist_version_id!).limit(1).single()).data!;
    expect((await service.from('artwork_versions').update({ client_checklist_version_id: other.id }).eq('id', v.id)).error).not.toBeNull();
    expect((await service.from('artwork_versions').update({ client_checklist_version_id: null }).eq('id', v.id)).error).not.toBeNull();
    expect((await w.admin.client.from('artwork_versions').update({ client_checklist_version_id: null }).eq('id', v.id).select('id')).data ?? []).toHaveLength(0);
  });

  it('the category default applies when the proof has no choice of its own; archived checklists are not applied', async () => {
    const cat = (await service.from('project_categories').select('id').eq('name', 'Packaging & Labels').single()).data!;
    const seeded = (await service.from('approval_checklist_category_defaults').select('template_id').eq('category_id', cat.id).eq('audience', 'client').single()).data!;
    const proj = (await service.from('projects').insert({ organisation_id: w.orgA.id, title: 'Alpha label', created_by: w.admin.id, category_id: cat.id }).select('id').single().throwOnError()).data!;
    const v = await publish(await newPackage({ project: proj.id }), proj.id);
    const tv = (await service.from('approval_checklist_versions').select('template_id').eq('id', v.client_checklist_version_id!).single()).data!;
    expect(tv.template_id).toBe(seeded.template_id);

    const gone = await checklist('client', [{ label: 'Temporary' }]);
    await w.admin.client.rpc('set_approval_checklist_archived', { p_template_id: gone, p_archived: true }).throwOnError();
    const v2 = await publish(await newPackage({ client: gone }));
    expect(v2.client_checklist_version_id).toBeNull();
  });
});

describe('approving requires the checklist (server-side)', () => {
  it('missing, unticked, invalid N/A and N/A without a required reason are all refused; nothing is recorded', async () => {
    const pkg = await newPackage({ client: clientList });
    const v = await publish(pkg);
    const cases: Array<[unknown, string]> = [
      [undefined, 'checklist_incomplete'],
      [{}, 'checklist_incomplete'],
      [{ item_1: { value: 'checked' }, item_2: { value: 'checked' } }, 'checklist_incomplete'],
      [{ ...full, item_1: { value: 'na', reason: 'x' } }, 'checklist_na_not_allowed'],
      [{ ...full, item_2: { value: 'na' } }, 'checklist_reason_required'],
      [{ ...full, item_2: { value: 'na', reason: '   ' } }, 'checklist_reason_required'],
      [{ ...full, item_3: { value: 'yes please' } }, 'checklist_invalid'],
      [['checked'], 'checklist_invalid'],
    ];
    for (const [answers, code] of cases) {
      const r = await approve(w.approverA.client, v.id, answers);
      expect(r.error?.message, JSON.stringify(answers)).toBe(code);
    }
    expect((await approve(w.approverA.client, v.id, { item_1: { value: 'checked' } })).error?.details).toBe('Barcode checked');
    expect((await service.from('artwork_approvals').select('id').eq('artwork_version_id', v.id)).data).toHaveLength(0);
  });

  it('a complete checklist approves, and the answers are stored with the approval (optional items may be left)', async () => {
    const pkg = await newPackage({ client: clientList });
    const v = await publish(pkg);
    const r = await approve(w.approverA.client, v.id, full);
    expect(r.error).toBeNull();
    const id = (r.data as { id: string }).id;
    const row = (await service.from('approval_checklist_responses').select('checklist_version_id, responses').eq('approval_id', id).single()).data!;
    expect(row.checklist_version_id).toBe(v.client_checklist_version_id);
    const resp = row.responses as Array<{ label: string; response: string; reason: string | null }>;
    expect(resp.map((x) => x.response)).toEqual(['checked', 'na', 'checked', 'unchecked']);
    expect(resp[1].reason).toBe('No barcode on this label');
    // Append-only, even for the service role.
    expect((await service.from('approval_checklist_responses').update({ responses: [] }).eq('approval_id', id)).error).not.toBeNull();
    expect((await service.from('approval_checklist_responses').delete().eq('approval_id', id)).error).not.toBeNull();
    // Visible to the client's organisation, not to another.
    expect((await w.managerA.client.from('approval_checklist_responses').select('approval_id').eq('approval_id', id)).data).toHaveLength(1);
    expect((await w.managerA.client.from('approval_checklist_versions').select('id').eq('id', v.client_checklist_version_id!)).data).toHaveLength(1);
    for (const c of [w.managerB.client, w.approverB.client, anonClient()]) {
      expect((await c.from('approval_checklist_responses').select('approval_id').eq('approval_id', id)).data ?? []).toHaveLength(0);
      expect((await c.from('approval_checklist_versions').select('id').eq('id', v.client_checklist_version_id!)).data ?? []).toHaveLength(0);
    }
  });

  it('a proof without a checklist approves exactly as before', async () => {
    const v = await publish(await newPackage());
    expect(v.client_checklist_version_id).toBeNull();
    expect((await approve(w.approverA.client, v.id)).error).toBeNull();
  });

  it('Red Cherry internal approval needs the internal checklist; clients never see internal checklists or answers', async () => {
    const pkg = await newPackage({ client: clientList, internal: internalList });
    const v = await publish(pkg);
    expect((await internal(w.admin.client, v.id)).error?.message).toBe('checklist_incomplete');
    const r = await internal(w.admin.client, v.id, { item_1: { value: 'checked' }, item_2: { value: 'na' } });
    expect(r.error).toBeNull();
    const id = (r.data as { id: string }).id;
    expect((await w.managerA.client.from('approval_checklist_responses').select('approval_id').eq('approval_id', id)).data ?? []).toHaveLength(0);
    expect((await w.managerA.client.from('approval_checklist_versions').select('id').eq('id', v.internal_checklist_version_id!)).data ?? []).toHaveLength(0);
    expect((await w.admin.client.from('approval_checklist_responses').select('approval_id').eq('approval_id', id)).data).toHaveLength(1);
    // The client's own approval still needs the client checklist.
    expect((await approve(w.approverA.client, v.id)).error?.message).toBe('checklist_incomplete');
    expect((await approve(w.approverA.client, v.id, full)).error).toBeNull();
  });

  it('an approval recorded by Red Cherry from email carries no client checklist and is not blocked by one', async () => {
    const v = await publish(await newPackage({ client: clientList }));
    const r = await w.admin.client.rpc('record_artwork_approval', {
      p_artwork_version_id: v.id, p_channel: 'email', p_client_contact_name: 'Mere (owner)', p_received_at: new Date().toISOString(),
      p_evidence_notes: 'Email “all good”', p_idempotency_key: randomUUID(),
    });
    expect(r.error).toBeNull();
    expect((await service.from('approval_checklist_responses').select('approval_id').eq('approval_id', (r.data as { id: string }).id)).data).toHaveLength(0);
  });

  it('a retry with the same idempotency key returns the first approval without storing a second set of answers', async () => {
    const v = await publish(await newPackage({ client: clientList }));
    const key = randomUUID();
    const call = () => w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: v.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: key, p_checklist: full as never });
    const [a, b] = await Promise.all([call(), call()]);
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    expect((a.data as { id: string }).id).toBe((b.data as { id: string }).id);
    expect((await service.from('approval_checklist_responses').select('approval_id').eq('approval_id', (a.data as { id: string }).id)).data).toHaveLength(1);
  });
});
