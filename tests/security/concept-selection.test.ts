/**
 * Enhancement E3b — design concept selection. Database / API level. Fictional data only.
 * A selection is never an approval; history is append-only; the settings Red
 * Cherry chose are enforced by the database; a chosen concept becomes a normal proof.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];

async function proofFile(project = w.projA1.id, org = w.orgA.id, clean = true) {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${org}/${id}/c.png`, original_filename: `concept-${id.slice(0, 4)}.png`, size_bytes: 10,
    status: clean ? 'available' : 'quarantined', scan_status: clean ? 'clean' : 'pending', sha256: 'c'.repeat(64),
  }).throwOnError();
  return id;
}
async function conceptPackage(settings: Record<string, boolean> = {}, n = 3) {
  const a = w.admin.client;
  const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Label concepts', p_proof_type: 'concept_selection' })).data as { id: string };
  if (Object.keys(settings).length) await a.from('proof_packages').update(settings).eq('id', pkg.id).throwOnError();
  const concepts: string[] = [];
  for (const title of ['Minimalist', 'Botanical', 'Contemporary'].slice(0, n)) {
    const c = (await a.from('design_concepts').insert({ proof_package_id: pkg.id, title, description: `${title} direction` } as never).select('id, label').single().throwOnError()).data!;
    await a.from('design_concept_files').insert({ concept_id: c.id, file_id: await proofFile() } as never).throwOnError();
    concepts.push(c.id);
  }
  return { pkg: pkg.id, concepts };
}
const publish = (pkg: string) => w.admin.client.rpc('publish_concept_review', { p_package_id: pkg, p_idempotency_key: randomUUID() });
const respond = (c: Client, pkg: string, kind: 'preference' | 'final', items: unknown[], extra: Record<string, unknown> = {}) =>
  c.rpc('submit_concept_response', { p_package_id: pkg, p_kind: kind, p_items: items as never, p_idempotency_key: randomUUID(), ...extra });

beforeAll(async () => { w = await buildWorld(); });

describe('presenting concepts', () => {
  it('labels concepts A, B, C; clients cannot see an unpublished review or its files', async () => {
    const p = await conceptPackage();
    const labels = (await service.from('design_concepts').select('label').eq('proof_package_id', p.pkg).order('label')).data!.map((r) => r.label);
    expect(labels).toEqual(['A', 'B', 'C']);
    for (const c of [w.managerA.client, w.approverA.client, w.contributorA.client]) {
      expect((await c.from('design_concepts').select('id').eq('proof_package_id', p.pkg)).data ?? []).toHaveLength(0);
      expect((await c.from('design_concept_files').select('file_id').in('concept_id', p.concepts)).data ?? []).toHaveLength(0);
      expect((await respond(c, p.pkg, 'preference', [{ concept_id: p.concepts[0], preferred: true }])).error?.message).toBe('not_found');
    }
  });

  it('publishing needs two concepts, each with released files; then concepts and settings are frozen', async () => {
    const one = await conceptPackage({}, 1);
    expect((await publish(one.pkg)).error?.message).toBe('concepts_need_two');
    const p = await conceptPackage();
    const pending = await proofFile(w.projA1.id, w.orgA.id, false);
    await w.admin.client.from('design_concept_files').insert({ concept_id: p.concepts[0], file_id: pending } as never).throwOnError();
    expect((await publish(p.pkg)).error?.message).toBe('files_not_ready');
    await w.admin.client.from('design_concept_files').delete().eq('file_id', pending).throwOnError();
    const empty = (await w.admin.client.from('design_concepts').insert({ proof_package_id: p.pkg, title: 'Bare' } as never).select('id').single()).data!;
    expect((await publish(p.pkg)).error?.message).toBe('concept_without_files');
    await w.admin.client.from('design_concepts').delete().eq('id', empty.id).throwOnError();

    const key = randomUUID();
    expect((await w.admin.client.rpc('publish_concept_review', { p_package_id: p.pkg, p_idempotency_key: key })).error).toBeNull();
    expect((await w.admin.client.rpc('publish_concept_review', { p_package_id: p.pkg, p_idempotency_key: key })).error).toBeNull(); // retry
    expect((await publish(p.pkg)).error?.message).toBe('concepts_published');
    // Frozen — even for the service role.
    expect((await service.from('design_concepts').update({ title: 'Changed' }).eq('id', p.concepts[0])).error?.message).toContain('concepts_published');
    expect((await service.from('design_concepts').delete().eq('id', p.concepts[0])).error?.message).toContain('concepts_published');
    expect((await service.from('design_concept_files').delete().eq('concept_id', p.concepts[0])).error?.message).toContain('concepts_published');
    expect((await service.from('proof_packages').update({ concept_allow_multiple: true }).eq('id', p.pkg)).error?.message).toContain('concepts_published');
    // Files snapshot and released to the client; the client is emailed.
    const files = (await w.managerA.client.from('design_concept_files').select('file_id, original_filename, sha256').in('concept_id', p.concepts)).data!;
    expect(files).toHaveLength(3);
    expect(files.every((f) => f.original_filename && f.sha256)).toBe(true);
    expect((await w.managerA.client.from('project_files').select('id').eq('id', files[0].file_id)).data).toHaveLength(1);
    expect((await service.from('notification_outbox').select('id').eq('template', 'client_concepts_ready').eq('payload->>proof_package_id', p.pkg)).data!.length).toBeGreaterThan(0);
    // Another organisation sees nothing.
    for (const c of [w.managerB.client, w.approverB.client, anonClient()]) {
      expect((await c.from('design_concepts').select('id').eq('proof_package_id', p.pkg)).data ?? []).toHaveLength(0);
      expect((await c.from('design_concept_files').select('file_id').in('concept_id', p.concepts)).data ?? []).toHaveLength(0);
    }
  });

  it('only Red Cherry creates concepts or changes settings', async () => {
    const p = await conceptPackage();
    expect((await w.managerA.client.from('design_concepts').insert({ proof_package_id: p.pkg, title: 'Mine' } as never)).error).not.toBeNull();
    await w.managerA.client.from('proof_packages').update({ concept_final_restricted: false }).eq('id', p.pkg);
    expect((await service.from('proof_packages').select('concept_final_restricted').eq('id', p.pkg).single()).data!.concept_final_restricted).toBe(true);
    expect((await w.managerA.client.rpc('publish_concept_review', { p_package_id: p.pkg, p_idempotency_key: randomUUID() })).error).not.toBeNull();
    // Concepts can only live in concept packages.
    expect((await w.admin.client.from('design_concepts').insert({ proof_package_id: w.pkgA1.id, title: 'Wrong place' } as never)).error?.message).toContain('not_a_concept_package');
  });
});

describe('selecting a direction is never an approval', () => {
  it('a concept package cannot have versions, approvals or the approved status', async () => {
    const p = await conceptPackage();
    await publish(p.pkg).then((r) => expect(r.error).toBeNull());
    expect((await w.admin.client.rpc('save_draft_version', { p_package_id: p.pkg })).error?.message).toBe('concept_selection_is_not_approval');
    expect((await service.from('artwork_versions').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, proof_package_id: p.pkg, status: 'draft', created_by: w.admin.id })).error?.message)
      .toContain('concept_selection_is_not_approval');
    expect((await service.from('proof_packages').update({ status: 'approved' }).eq('id', p.pkg)).error?.message).toContain('concept_never_approved');
    expect((await service.from('artwork_approvals').insert({
      organisation_id: w.orgA.id, project_id: w.projA1.id, artwork_version_id: w.verA1.id, proof_package_id: p.pkg, approver_id: w.approverA.id,
      permission_id: w.permA.id, approval_type: 'client', approver_role: 'designated_client_approver', channel: 'portal',
      declaration_version: 'client-v2', declaration_text: 'x', project_title: 'x', version_number: 1, file_names: 'x', idempotency_key: randomUUID(),
    } as never)).error).not.toBeNull();
    // A final selection sets "direction selected" — not approved.
    expect((await respond(w.approverA.client, p.pkg, 'final', [{ concept_id: p.concepts[1], preferred: true }])).error).toBeNull();
    const pkg = (await service.from('proof_packages').select('status').eq('id', p.pkg).single()).data!;
    expect(pkg.status).toBe('direction_selected');
    expect((await service.from('artwork_approvals').select('id').eq('proof_package_id', p.pkg)).data).toHaveLength(0);
  });
});

describe('client responses', () => {
  it('settings are enforced: one choice, no ranking, changes allowed, none-suitable allowed', async () => {
    const p = await conceptPackage();
    await publish(p.pkg);
    const [a, b, c] = p.concepts;
    const cases: Array<[unknown[], Record<string, unknown>, string]> = [
      [[], {}, 'concept_choose_one'],
      [[{ concept_id: a, preferred: true }, { concept_id: b, preferred: true }], {}, 'concept_only_one'],
      [[{ concept_id: a, preferred: true, rank: 1 }], {}, 'concept_ranking_not_allowed'],
      [[{ concept_id: a, preferred: true }], { p_none_suitable: true }, 'concept_none_with_preference'],
      [[{ concept_id: w.pkgA1.id, preferred: true }], {}, 'concept_invalid'],
      [[{ concept_id: a, preferred: true }, { concept_id: a }], {}, 'concept_invalid'],
      [[{ concept_id: 'not-a-uuid', preferred: true }], {}, 'concept_invalid'],
    ];
    for (const [items, extra, code] of cases) {
      expect((await respond(w.contributorA.client, p.pkg, 'preference', items, extra)).error?.message, JSON.stringify(items)).toBe(code);
    }
    const ok = await respond(w.contributorA.client, p.pkg, 'preference', [
      { concept_id: a, preferred: true, likes: 'The clean layout' },
      { concept_id: b, likes: 'The colour palette', dislikes: 'Too busy' },
      { concept_id: c, changes: 'Try a lighter green' },
    ], { p_reason: 'Easiest to read on shelf', p_combination_note: 'Concept A layout with Concept B colours' });
    expect(ok.error).toBeNull();
    expect((await respond(w.managerA.client, p.pkg, 'preference', [], { p_none_suitable: true, p_reason: 'None feel premium enough' })).error).toBeNull();
  });

  it('multiple choice and ranking when enabled; changes and none-suitable refused when disabled', async () => {
    const p = await conceptPackage({ concept_allow_multiple: true, concept_allow_ranking: true, concept_allow_changes: false, concept_allow_none: false });
    await publish(p.pkg);
    const [a, b, c] = p.concepts;
    expect((await respond(w.managerA.client, p.pkg, 'preference', [{ concept_id: a, preferred: true, changes: 'x' }])).error?.message).toBe('concept_changes_not_allowed');
    expect((await respond(w.managerA.client, p.pkg, 'preference', [], { p_none_suitable: true })).error?.message).toBe('concept_none_not_allowed');
    expect((await respond(w.managerA.client, p.pkg, 'preference', [{ concept_id: a, preferred: true, rank: 1 }, { concept_id: b, preferred: true, rank: 1 }])).error?.message).toBe('concept_rank_invalid');
    const r = await respond(w.managerA.client, p.pkg, 'preference', [{ concept_id: c, preferred: true, rank: 1 }, { concept_id: a, preferred: true, rank: 2 }, { concept_id: b, rank: 3 }]);
    expect(r.error).toBeNull();
    const items = (await service.from('concept_response_items').select('concept_id, preferred, rank').eq('response_id', (r.data as { id: string }).id).order('rank')).data!;
    expect(items.map((i) => [i.concept_id, i.preferred])).toEqual([[c, true], [a, true], [b, false]]);
  });

  it('final selection can be restricted to designated approvers, or opened to everyone on the project', async () => {
    const restricted = await conceptPackage();
    await publish(restricted.pkg);
    const pick = [{ concept_id: restricted.concepts[0], preferred: true }];
    expect((await respond(w.contributorA.client, restricted.pkg, 'final', pick)).error?.message).toBe('concept_final_not_authorised');
    expect((await respond(w.managerA.client, restricted.pkg, 'final', pick)).error?.message).toBe('concept_final_not_authorised');
    expect((await respond(w.contributorA.client, restricted.pkg, 'preference', pick)).error).toBeNull(); // preferences are still welcome
    expect((await respond(w.approverA.client, restricted.pkg, 'final', pick)).error).toBeNull();

    const open = await conceptPackage({ concept_final_restricted: false });
    await publish(open.pkg);
    expect((await respond(w.contributorA.client, open.pkg, 'final', [{ concept_id: open.concepts[2], preferred: true }])).error).toBeNull();
    // Red Cherry cannot submit on the client's behalf; another organisation cannot respond at all.
    expect((await respond(w.admin.client, open.pkg, 'preference', pick)).error?.message).toBe('concept_not_authorised');
    expect((await respond(w.managerB.client, open.pkg, 'preference', [{ concept_id: open.concepts[0], preferred: true }])).error?.message).toBe('not_found');
  });

  it('changing a selection adds a new record that supersedes the old one; nothing is overwritten; Red Cherry is notified each time', async () => {
    const p = await conceptPackage();
    await publish(p.pkg);
    const first = (await respond(w.approverA.client, p.pkg, 'final', [{ concept_id: p.concepts[0], preferred: true }])).data as { id: string };
    const second = (await respond(w.approverA.client, p.pkg, 'final', [{ concept_id: p.concepts[1], preferred: true }], { p_reason: 'Changed my mind' })).data as { id: string; supersedes_id: string };
    expect(second.supersedes_id).toBe(first.id);
    const all = (await w.managerA.client.from('concept_responses').select('id, kind').eq('proof_package_id', p.pkg)).data!;
    expect(all.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());
    expect((await service.from('proof_packages').select('selected_response_id').eq('id', p.pkg).single()).data!.selected_response_id).toBe(second.id);
    // Append-only, even for the service role.
    expect((await service.from('concept_responses').update({ reason: 'edited' }).eq('id', first.id)).error).not.toBeNull();
    expect((await service.from('concept_responses').delete().eq('id', first.id)).error).not.toBeNull();
    expect((await service.from('concept_response_items').update({ likes: 'edited' }).eq('response_id', first.id)).error).not.toBeNull();
    // Clients cannot write responses directly.
    expect((await w.approverA.client.from('concept_responses').insert({ organisation_id: w.orgA.id, project_id: w.projA1.id, proof_package_id: p.pkg, submitted_by: w.approverA.id, kind: 'final', idempotency_key: randomUUID() } as never)).error).not.toBeNull();
    const mail = (await service.from('notification_outbox').select('dedupe_key, payload').eq('template', 'admin_concept_response').in('payload->>proof_package_id', [p.pkg])).data!;
    expect(mail.length).toBeGreaterThanOrEqual(2);
    expect(mail.some((m) => (m.payload as { changed: boolean }).changed)).toBe(true);
    // Another organisation cannot read the history.
    expect((await w.managerB.client.from('concept_responses').select('id').eq('proof_package_id', p.pkg)).data ?? []).toHaveLength(0);
    expect((await w.managerB.client.from('concept_response_items').select('concept_id').eq('response_id', first.id)).data ?? []).toHaveLength(0);
  });

  it('a retry with the same key returns the same response', async () => {
    const p = await conceptPackage();
    await publish(p.pkg);
    const key = randomUUID();
    const call = () => w.contributorA.client.rpc('submit_concept_response', { p_package_id: p.pkg, p_kind: 'preference', p_items: [{ concept_id: p.concepts[0], preferred: true }] as never, p_idempotency_key: key });
    const [x, y] = await Promise.all([call(), call()]);
    expect(x.error).toBeNull();
    expect(y.error).toBeNull();
    expect((x.data as { id: string }).id).toBe((y.data as { id: string }).id);
  });
});

describe('developing the chosen concept', () => {
  it('creates a normal artwork proof with the concept files in a draft; responses then close', async () => {
    const p = await conceptPackage();
    await publish(p.pkg);
    await respond(w.approverA.client, p.pkg, 'final', [{ concept_id: p.concepts[1], preferred: true }]);
    expect((await w.managerA.client.rpc('develop_concept', { p_concept_id: p.concepts[1] })).error).not.toBeNull();
    const r = await w.admin.client.rpc('develop_concept', { p_concept_id: p.concepts[1] });
    expect(r.error).toBeNull();
    const pkg = r.data as { id: string; proof_type: string; status: string; developed_from_concept_id: string };
    expect(pkg.proof_type).toBe('artwork');
    expect(pkg.developed_from_concept_id).toBe(p.concepts[1]);
    expect((await w.admin.client.rpc('develop_concept', { p_concept_id: p.concepts[1] })).data).toMatchObject({ id: pkg.id }); // idempotent
    const draft = (await service.from('artwork_versions').select('id, status, files:artwork_version_files(file_id)').eq('proof_package_id', pkg.id).single()).data!;
    expect(draft.status).toBe('draft');
    const conceptFiles = (await service.from('design_concept_files').select('file_id').eq('concept_id', p.concepts[1])).data!.map((f) => f.file_id);
    expect(draft.files.map((f) => f.file_id)).toEqual(conceptFiles);
    // The developed proof follows the normal workflow: publish → approve.
    await w.admin.client.rpc('publish_artwork_version', { p_version_id: draft.id, p_idempotency_key: randomUUID() }).throwOnError();
    expect((await w.approverA.client.rpc('approve_artwork', { p_artwork_version_id: draft.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID() })).error).toBeNull();
    // The concept review is closed to further selections.
    expect((await respond(w.approverA.client, p.pkg, 'final', [{ concept_id: p.concepts[0], preferred: true }])).error?.message).toBe('concept_review_closed');
  });
});
