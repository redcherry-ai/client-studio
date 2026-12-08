import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * PDF page previews (enhancement E3d). Runs in the scan worker, after files are
 * released. Uses poppler-utils (pdfinfo + pdftoppm) on the worker host only;
 * the PDF has already passed the malware scan. Pages are rendered to PNG and
 * stored privately in project-files under previews/<file id>/.
 */
export type RenderedPage = { page: number; png: Uint8Array; width: number; height: number };
export type PdfRenderer = (pdf: Uint8Array, maxPages: number) => Promise<{ pageCount: number; pages: RenderedPage[] }>;
export type PreviewSummary = { claimed: number; ready: number; failed: number };

type Claimed = { file_id: string; organisation_id: string; object_path: string; original_filename: string };

const run = (cmd: string, args: string[], timeoutMs: number) =>
  new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

/** PNG width/height from the IHDR chunk. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

/** Renders with poppler-utils. Each page's longest side is scaled to 1400 px. */
export const popplerRenderer: PdfRenderer = async (pdf, maxPages) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rc-preview-'));
  try {
    const input = path.join(dir, 'in.pdf');
    await writeFile(input, pdf);
    const info = await run('pdfinfo', [input], 30_000);
    const pageCount = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? 0);
    if (!pageCount) throw new Error('no pages');
    const last = Math.min(pageCount, maxPages);
    await run('pdftoppm', ['-png', '-scale-to', '1400', '-f', '1', '-l', String(last), input, path.join(dir, 'page')], 120_000);
    const files = (await readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f));
    const pages: RenderedPage[] = [];
    for (const f of files) {
      const png = new Uint8Array(await readFile(path.join(dir, f)));
      const size = pngSize(png);
      if (!size) continue;
      pages.push({ page: Number(/(\d+)\.png$/.exec(f)![1]), png, ...size });
    }
    pages.sort((a, b) => a.page - b.page);
    return { pageCount, pages };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

export async function processPreviewQueue(admin: SupabaseClient, render: PdfRenderer, limit = 3, maxPages = 20): Promise<PreviewSummary> {
  const { data, error } = await admin.rpc('claim_files_for_preview', { p_limit: limit });
  if (error) throw error;
  const files = (data ?? []) as Claimed[];
  const summary: PreviewSummary = { claimed: files.length, ready: 0, failed: 0 };
  for (const f of files) {
    try {
      const { data: blob, error: dl } = await admin.storage.from('project-files').download(f.object_path);
      if (dl || !blob) throw new Error(`download failed: ${dl?.message ?? 'no data'}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') {
        await admin.rpc('record_file_preview', { p_file_id: f.file_id, p_status: 'unsupported', p_detail: 'Not a PDF document' }).throwOnError();
        continue;
      }
      const { pageCount, pages } = await render(bytes, maxPages);
      if (pages.length === 0) throw new Error('no pages rendered');
      const recorded = [];
      for (const p of pages) {
        const objectPath = `previews/${f.file_id}/page-${p.page}.png`;
        const { error: up } = await admin.storage.from('project-files').upload(objectPath, p.png, { upsert: true, contentType: 'image/png' });
        if (up) throw new Error(`upload failed: ${up.message}`);
        recorded.push({ page: p.page, path: objectPath, width: p.width, height: p.height });
      }
      await admin.rpc('record_file_preview', { p_file_id: f.file_id, p_status: 'ready', p_page_count: pageCount, p_pages: recorded }).throwOnError();
      summary.ready++;
    } catch (e) {
      summary.failed++;
      const detail = e instanceof Error ? e.message : String(e);
      await admin.rpc('record_file_preview', { p_file_id: f.file_id, p_status: 'failed', p_detail: detail.slice(0, 500) });
    }
  }
  return summary;
}
