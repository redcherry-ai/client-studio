/**
 * Enhancement E3e — approval certificates. Built from the record only, for
 * viewers who may see it; downloads are audited. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';
import { pdfText } from '../pdf-text';
import { buildCertificate, loadCertificateRecord, recordFingerprint } from '../../src/lib/certificates';

let w: World;
type Client = World['admin']['client'];
let v1: string;
let clientApproval: string;
let internalApproval: string;

async function proofFile() {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${w.orgA.id}/${id}/p.pdf`, original_filename: `cert-${id.slice(0, 4)}.pdf`, size_bytes: 2048, status: 'available', scan_status: 'clean', sha256: 'd'.repeat(64),
  }).throwOnError();
  return id;
}
async function publish(pkg: string) {
  const a = w.admin.client;
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg })).data as { id: string };
  await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile() }).throwOnError();
  await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
  return v.id;
}
const approvalId = async (version: string, type: string) =>
  (await service.from('artwork_approvals').select('id').eq('artwork_version_id', version).eq('approval_type', type).single()).data!.id;

beforeAll(async () => {
  w = await buildWorld();
  await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id).throwOnError();
  const a = w.admin.client;
  const t = (await a.from('approval_checklist_templates').insert({ name: `Cert list ${randomUUID().slice(0, 6)}`, audience: 'client' }).select('id').single().throwOnError()).data!;
  await a.from('approval_checklist_items').insert([
    { template_id: t.id, sort_order: 0, label: 'Spelling checked', required: true, allow_na: false, na_reason_required: false },
    { template_id: t.id, sort_order: 1, label: 'Barcode checked', required: true, allow_na: true, na_reason_required: true },
  ]).throwOnError();
  await a.rpc('publish_approval_checklist', { p_template_id: t.id }).throwOnError();
  const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'Certificate poster', p_proof_type: 'artwork' })).data as { id: string };
  await a.from('proof_packages').update({ client_checklist_template_id: t.id }).eq('id', pkg.id).throwOnError();
  v1 = await publish(pkg.id);
  await (w.approverA.client as Client).rpc('approve_artwork', {
    p_artwork_version_id: v1, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(),
    p_checklist: { item_1: { value: 'checked' }, item_2: { value: 'na', reason: 'No barcode on a poster' } } as never,
  }).throwOnError();
  await a.rpc('approve_internally', { p_artwork_version_id: v1, p_declaration_version: 'internal-v1', p_confirmed: true, p_idempotency_key: randomUUID() }).throwOnError();
  clientApproval = await approvalId(v1, 'client');
  internalApproval = await approvalId(v1, 'internal');
}, 90_000);

describe('approval certificates', () => {
  it('the certificate matches the stored record exactly', async () => {
    const r = (await loadCertificateRecord(w.managerA.client as never, clientApproval))!;
    const row = (await service.from('artwork_approvals').select('approved_at, declaration_text, version_number, files:artwork_approval_files(sha256)').eq('id', clientApproval).single()).data!;
    expect(new Date(r.approved_at).getTime()).toBe(new Date(row.approved_at).getTime());
    expect(r.declaration_text).toBe(row.declaration_text);
    expect(r.files.map((f) => f.sha256)).toEqual(row.files.map((f) => f.sha256));
    const t = pdfText(await buildCertificate(r));
    expect(t).toContain('Artwork approval certificate (client approval)');
    expect(t).toContain('Certificate poster');
    expect(t).toContain(`Version ${row.version_number}`);
    expect(t).toContain('No barcode on a poster');
    expect(t).toContain(row.declaration_text.slice(0, 40));
    expect(t.replace(/ /g, '')).toContain('d'.repeat(64));
    expect(t.replace(/ /g, '')).toContain(recordFingerprint(r));
    // Same record → same fingerprint, whoever generates it.
    expect(recordFingerprint((await loadCertificateRecord(w.admin.client as never, clientApproval))!)).toBe(recordFingerprint(r));
  });

  it('internal approvals are titled as Red Cherry records, not client approval', async () => {
    const t = pdfText(await buildCertificate((await loadCertificateRecord(w.admin.client as never, internalApproval))!));
    expect(t).toContain('Red Cherry internal artwork approval record');
    expect(t).toContain('not the client’s approval');
  });

  it('other organisations and signed-out callers cannot load or log a certificate', async () => {
    for (const c of [w.managerB.client, w.approverB.client]) {
      expect(await loadCertificateRecord(c as never, clientApproval)).toBeNull();
      expect((await c.rpc('record_certificate_download', { p_approval_id: clientApproval })).error?.message).toBe('not_found');
    }
    expect((await anonClient().rpc('record_certificate_download', { p_approval_id: clientApproval })).error).not.toBeNull();
  });

  it('downloads are audited (Red Cherry only sees the audit entry)', async () => {
    await w.managerA.client.rpc('record_certificate_download', { p_approval_id: clientApproval }).throwOnError();
    const log = (await service.from('activity_events').select('actor_id, client_visible').eq('event_type', 'approval.certificate_downloaded').eq('entity_id', clientApproval)).data!;
    expect(log.some((l) => l.actor_id === w.managerA.id && l.client_visible === false)).toBe(true);
    expect((await w.managerA.client.from('activity_events').select('id').eq('event_type', 'approval.certificate_downloaded').eq('entity_id', clientApproval)).data).toEqual([]);
  });

  it('historical certificates stay available after a newer version is published', async () => {
    const pkg = (await service.from('artwork_versions').select('proof_package_id').eq('id', v1).single()).data!.proof_package_id;
    const before = recordFingerprint((await loadCertificateRecord(w.managerA.client as never, clientApproval))!);
    await publish(pkg); // Red Cherry can still issue a revised version after approval
    expect((await service.from('artwork_versions').select('version_number, status').eq('proof_package_id', pkg).order('version_number')).data)
      .toEqual([{ version_number: 1, status: 'superseded' }, { version_number: 2, status: 'published' }]);
    const after = (await loadCertificateRecord(w.managerA.client as never, clientApproval))!;
    expect(after.version_number).toBe(1);
    expect(recordFingerprint(after)).toBe(before);
  });
});
