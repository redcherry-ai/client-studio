/**
 * Enhancement E4e — bulk downloads. Every file is authorised one by one, as the
 * requesting user; internal files never reach a client bundle. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildWorld, service, type World } from './fixtures';
import { authoriseBundle } from '../../src/lib/files/bundle';

let w: World;
const ids: Record<string, string> = {};

async function file(org: string, project: string, name: string, o: Record<string, unknown> = {}, bytes = 'fictional bytes') {
  const id = randomUUID();
  const path = `${org}/${id}/${name}`;
  await service.storage.from('project-files').upload(path, new TextEncoder().encode(bytes), { contentType: 'application/octet-stream' })
    .then((r) => { if (r.error) throw r.error; });
  await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: w.admin.id, category: 'deliverable', bucket: 'project-files', object_path: path,
    original_filename: name, size_bytes: bytes.length, sha256: 'c'.repeat(64), status: 'available', scan_status: 'clean', client_visible: true, ...o,
  }).throwOnError();
  return id;
}

beforeAll(async () => {
  w = await buildWorld();
  ids.shared = await file(w.orgA.id, w.projA1.id, 'final-logo.pdf', {}, 'shared final logo');
  ids.shared2 = await file(w.orgA.id, w.projA1.id, 'final-logo.pdf', { category: 'client_document' });   // same name → renamed in the ZIP
  ids.working = await file(w.orgA.id, w.projA1.id, 'layers.pdf', { category: 'working_file', client_visible: false });
  ids.hidden = await file(w.orgA.id, w.projA1.id, 'draft-quote.pdf', { category: 'client_document', client_visible: false });
  ids.quarantined = await file(w.orgA.id, w.projA1.id, 'waiting.pdf', { status: 'quarantined', scan_status: 'pending', bucket: 'project-files' });
  ids.otherOrg = await file(w.orgB.id, w.projB1.id, 'bravo-secret.pdf');
}, 60_000);

const all = () => Object.values(ids);

describe('bulk downloads', () => {
  it('a client manager gets only shared, released files of that project; links fetch the exact bytes', async () => {
    const { plan, links } = await authoriseBundle(w.managerA.client, service, w.projA1.id, all(), false);
    const got = plan.parts.flat();
    expect(got.map((e) => e.id).sort()).toEqual([ids.shared, ids.shared2].sort());
    expect(got.map((e) => e.name).sort()).toEqual(['final-logo (2).pdf', 'final-logo.pdf']);
    const reasons = Object.fromEntries(plan.excluded.map((e) => [e.id, e.reason]));
    // Internal rows are invisible to the client (RLS) — reported as not found, never as "internal".
    expect(reasons[ids.working]).toBe('not_found');
    expect(reasons[ids.hidden]).toBe('not_found');
    expect(reasons[ids.otherOrg]).toBe('not_found');
    expect(reasons[ids.quarantined]).toBe('not_found');   // unreleased files are invisible to clients too
    const res = await fetch(links![ids.shared]);
    expect(await res.text()).toBe('shared final logo');
  });

  it('even if a client asks for another organisation’s or another project’s files, nothing is signed for them', async () => {
    const { plan, links } = await authoriseBundle(w.managerB.client, service, w.projB1.id, all(), false);
    expect(plan.parts.flat().map((e) => e.id)).toEqual([ids.otherOrg]);
    expect(Object.keys(links!)).toEqual([ids.otherOrg]);
    const cross = await authoriseBundle(w.managerB.client, service, w.projA1.id, all(), false);
    expect(cross.plan.parts).toEqual([]);
  });

  it('a contributor without access to the project gets nothing', async () => {
    const { plan } = await authoriseBundle(w.approverB.client, service, w.projA1.id, all(), false);
    expect(plan.parts).toEqual([]);
  });

  it('Red Cherry can include internal files; each included file is recorded as downloaded', async () => {
    const before = new Date(Date.now() - 1000).toISOString();
    const { plan } = await authoriseBundle(w.admin.client, service, w.projA1.id, all(), true);
    expect(plan.parts.flat().map((e) => e.id).sort()).toEqual([ids.shared, ids.shared2, ids.working, ids.hidden].sort());
    expect(plan.excluded.find((e) => e.id === ids.quarantined)?.reason).toBe('not_released');   // never before the virus scan
    const logged = (await service.from('activity_events').select('entity_id').eq('event_type', 'file.downloaded').gte('created_at', before).eq('actor_id', w.admin.id)).data!;
    expect(new Set(logged.map((l) => l.entity_id))).toEqual(new Set([ids.shared, ids.shared2, ids.working, ids.hidden]));
  });
});
