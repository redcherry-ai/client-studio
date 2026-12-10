/**
 * Enhancement E3d — version comparison, "what changed" summaries and PDF page
 * previews. Database / API level plus the real worker renderer. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { tinyPdf } from '../pdf-fixture';
import { buildWorld, directVersion, proofPackage, service, type World } from './fixtures';
import { fileRenderer, pngSize, popplerRenderer, processPreviewQueue } from '../../src/lib/scanning/previews';

let w: World;

async function storedProof(org: string, project: string, by: string, name: string, bytes: Uint8Array, category = 'proof', clientVisible = false) {
  const id = randomUUID();
  const path = `${org}/${id}/${name}`;
  await service.storage.from('project-files').upload(path, bytes, { contentType: 'application/octet-stream' }).then((r) => { if (r.error) throw r.error; });
  return (await service.from('project_files').insert({
    id, organisation_id: org, project_id: project, uploaded_by: by, category, bucket: 'project-files', object_path: path,
    original_filename: name, mime_type: 'application/pdf', size_bytes: bytes.length, sha256: 'a'.repeat(64), status: 'available', scan_status: 'clean', client_visible: clientVisible, // proofs: as uploaded by Red Cherry; publishing shares them
  }).select('id').single().throwOnError()).data!;
}

beforeAll(async () => { w = await buildWorld(); }, 60_000);

describe('what changed summaries', () => {
  it('only Red Cherry can write one, only on a draft; it is frozen once published (even for the service role)', async () => {
    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Summary test');
    const v = await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [w.fileA1.id], by: w.admin.id });
    const deny = await w.managerA.client.rpc('set_version_change_summary', { p_version_id: v.id, p_summary: 'sneaky' });
    expect(deny.error?.message).toBe('not_authorised');
    await w.admin.client.rpc('set_version_change_summary', { p_version_id: v.id, p_summary: '  Larger date; new photo  ' }).throwOnError();
    expect((await service.from('artwork_versions').select('change_summary').eq('id', v.id).single()).data!.change_summary).toBe('Larger date; new photo');
    const long = await w.admin.client.rpc('set_version_change_summary', { p_version_id: v.id, p_summary: 'x'.repeat(2001) });
    expect(long.error?.message).toBe('change_summary_too_long');

    // Draft summaries are not visible to the client.
    expect((await w.managerA.client.from('artwork_versions').select('id').eq('id', v.id)).data).toEqual([]);

    await service.from('artwork_versions').update({ status: 'published', version_number: 2, published_at: new Date().toISOString(), published_by: w.admin.id }).eq('id', v.id).throwOnError();
    expect((await w.managerA.client.from('artwork_versions').select('change_summary').eq('id', v.id).single()).data!.change_summary).toBe('Larger date; new photo');
    expect((await w.managerB.client.from('artwork_versions').select('id').eq('id', v.id)).data).toEqual([]);
    const late = await w.admin.client.rpc('set_version_change_summary', { p_version_id: v.id, p_summary: 'rewritten' });
    expect(late.error?.message).toBe('published_artwork_is_immutable');
    const direct = await service.from('artwork_versions').update({ change_summary: 'rewritten' }).eq('id', v.id);
    expect(direct.error?.message).toBe('published_artwork_is_immutable');
  });
});

describe('PDF page previews', () => {
  it('the renderer turns PDF pages into PNG images and respects the page cap', async () => {
    const r = await popplerRenderer(tinyPdf(3), 2);
    expect(r.pageCount).toBe(3);
    expect(r.pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pngSize(r.pages[0].png)?.width).toBeGreaterThan(100);
    expect(Math.max(r.pages[0].width, r.pages[0].height)).toBe(1400);
  }, 30_000);

  it('only the service role can drive the preview queue', async () => {
    for (const c of [w.admin.client, w.managerA.client]) {
      expect((await c.rpc('claim_files_for_preview', { p_limit: 1 })).error).not.toBeNull();
      expect((await c.rpc('record_file_preview', { p_file_id: w.fileA1.id, p_status: 'ready' })).error).not.toBeNull();
    }
    expect((await w.admin.client.from('file_previews').insert({ file_id: w.fileA1.id, organisation_id: w.orgA.id })).error).not.toBeNull();
  });

  it('the worker renders released proof PDFs; pages are visible exactly when the file is', async () => {
    const good = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `cmp-${randomUUID().slice(0, 6)}.pdf`, tinyPdf(2));
    const fake = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `fake-${randomUUID().slice(0, 6)}.pdf`, new TextEncoder().encode('not a pdf'));
    // Other tests leave fixture rows with no stored bytes in the queue; work through it until ours are done.
    for (let i = 0; i < 100; i++) {
      const s = await processPreviewQueue(service, fileRenderer, 20, 20);
      const mine = (await service.from('file_previews').select('status').in('file_id', [good.id, fake.id])).data!;
      if (s.claimed === 0 || (mine.length === 2 && mine.every((m) => ['ready', 'unsupported', 'failed'].includes(m.status)))) break;
    }
    const prev = (await service.from('file_previews').select('file_id, status, page_count, pages_rendered').in('file_id', [good.id, fake.id])).data!;
    expect(prev.find((p) => p.file_id === good.id)).toMatchObject({ status: 'ready', page_count: 2, pages_rendered: 2 });
    expect(prev.find((p) => p.file_id === fake.id)?.status).toBe('unsupported');
    const pages = (await service.from('file_preview_pages').select('page_number, object_path').eq('file_id', good.id).order('page_number')).data!;
    expect(pages.map((p) => p.page_number)).toEqual([1, 2]);
    expect(pages[0].object_path).toBe(`previews/${good.id}/page-1.png`);

    // Not yet in a published version: the client cannot see the file, so not its pages either.
    const before = (await w.managerA.client.from('project_files').select('id').eq('id', good.id)).data!;
    const beforePages = (await w.managerA.client.from('file_preview_pages').select('page_number').eq('file_id', good.id)).data!;
    expect(before).toEqual([]);
    expect(beforePages).toEqual([]);

    const pkg = await proofPackage(w.orgA.id, w.projA1.id, w.admin.id, 'Preview test');
    await directVersion({ org: w.orgA.id, project: w.projA1.id, pkg: pkg.id, files: [good.id], n: 1, publish: true, by: w.admin.id });
    await service.from('project_files').update({ client_visible: true }).eq('id', good.id).throwOnError(); // what publish_artwork_version does
    expect((await w.managerA.client.from('file_preview_pages').select('page_number').eq('file_id', good.id)).data!.length).toBe(2);
    expect((await w.managerA.client.from('file_previews').select('status').eq('file_id', good.id).single()).data!.status).toBe('ready');
    expect((await w.managerB.client.from('file_preview_pages').select('page_number').eq('file_id', good.id)).data).toEqual([]);
    expect((await w.managerB.client.from('file_previews').select('status').eq('file_id', good.id)).data).toEqual([]);

    // The PNGs are private: a client cannot read them from storage directly.
    const direct = await w.managerA.client.storage.from('project-files').download(pages[0].object_path);
    expect(direct.data).toBeNull();
    // Clients cannot alter preview rows.
    await w.managerA.client.from('file_preview_pages').delete().eq('file_id', good.id);
    expect((await service.from('file_preview_pages').select('page_number').eq('file_id', good.id)).data!.length).toBe(2);
  }, 180_000);

  it('every released PDF gets previews, not only proofs; an internal working file stays hidden from the client', async () => {
    const doc = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `doc-${randomUUID().slice(0, 6)}.pdf`, tinyPdf(1), 'client_document', true);
    const internal = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `work-${randomUUID().slice(0, 6)}.pdf`, tinyPdf(1), 'working_file', false);
    for (let i = 0; i < 100; i++) {
      const s = await processPreviewQueue(service, fileRenderer, 20, 20);
      const mine = (await service.from('file_previews').select('status').in('file_id', [doc.id, internal.id])).data!;
      if (s.claimed === 0 || (mine.length === 2 && mine.every((m) => ['ready', 'unsupported', 'failed'].includes(m.status)))) break;
    }
    const prev = (await service.from('file_previews').select('file_id, status').in('file_id', [doc.id, internal.id])).data!;
    expect(prev.map((p) => p.status)).toEqual(['ready', 'ready']);
    expect((await w.managerA.client.from('file_preview_pages').select('page_number').eq('file_id', doc.id)).data!.length).toBe(1);
    expect((await w.managerA.client.from('file_preview_pages').select('page_number').eq('file_id', internal.id)).data).toEqual([]);
    expect((await w.managerB.client.from('file_preview_pages').select('page_number').eq('file_id', doc.id)).data).toEqual([]);
    expect((await w.admin.client.from('file_preview_pages').select('page_number').eq('file_id', internal.id)).data!.length).toBe(1);
  }, 180_000);
  it('logos and design files (EPS, SVG) get a preview; a file disguised as one is unsupported; other types are never queued', async () => {
    const t = (s: string) => new TextEncoder().encode(s);
    const tag = randomUUID().slice(0, 6);
    const eps = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `logo-${tag}.EPS`,
      t('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 120 60\n0 0 120 60 rectfill showpage\n'), 'client_document', true);
    const svg = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `mark-${tag}.svg`,
      t('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10"/></svg>'), 'client_document', true);
    const fake = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `fake-${tag}.gif`, tinyPdf(1), 'client_document', true);
    const txt = await storedProof(w.orgA.id, w.projA1.id, w.admin.id, `notes-${tag}.txt`, t('hello'), 'client_document', true);
    const ids = [eps.id, svg.id, fake.id];
    for (let i = 0; i < 100; i++) {
      const s = await processPreviewQueue(service, fileRenderer, 20, 20);
      const mine = (await service.from('file_previews').select('status').in('file_id', ids)).data!;
      if (s.claimed === 0 || (mine.length === 3 && mine.every((m) => ['ready', 'unsupported', 'failed'].includes(m.status)))) break;
    }
    const status = new Map((await service.from('file_previews').select('file_id, status').in('file_id', [...ids, txt.id])).data!.map((p) => [p.file_id, p.status]));
    expect(status.get(eps.id)).toBe('ready');
    expect(status.get(svg.id)).toBe('ready');
    expect(status.get(fake.id)).toBe('unsupported');
    expect(status.has(txt.id)).toBe(false);
    expect((await w.managerA.client.from('file_preview_pages').select('page_number').eq('file_id', eps.id)).data!.length).toBe(1);
    expect((await w.managerB.client.from('file_preview_pages').select('page_number').eq('file_id', eps.id)).data).toEqual([]);
  }, 180_000);
});
