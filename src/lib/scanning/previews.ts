import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Page and image previews (E3d, extended). Runs in the scan worker, only for
 * files that have ALREADY passed the malware scan and been released. Every
 * format is converted to PNG on the worker host; the portal only ever shows
 * those PNGs (in <img>), never the original file. Stored privately in
 * project-files under previews/<file id>/.
 *
 *   PDF, PDF-compatible AI   poppler (pdfinfo + pdftoppm), up to maxPages pages
 *   EPS, PostScript AI       Ghostscript with -dSAFER, first page
 *   SVG                      librsvg (rsvg-convert): no scripts, no network,
 *                            no files outside its own empty temp folder
 *   GIF TIFF BMP HEIC PSD    ImageMagick with the coder forced from the verified
 *                            file signature (never guessed), strict resource
 *                            limits, first frame / flattened composite only
 *
 * Bytes that don't match the extension's real format are recorded as
 * 'unsupported' and never handed to a converter.
 */
export type RenderedPage = { page: number; png: Uint8Array; width: number; height: number };
export type PdfRenderer = (pdf: Uint8Array, maxPages: number) => Promise<{ pageCount: number; pages: RenderedPage[] }>;
/** Renders any supported file; 'unsupported' when the bytes are not the format the name claims. */
export type FileRenderer = (bytes: Uint8Array, filename: string, maxPages: number) => Promise<{ pageCount: number; pages: RenderedPage[] } | 'unsupported'>;

/** Extensions the worker makes previews for (keep in step with claim_files_for_preview). */
export const RENDERED_EXTENSIONS = ['pdf', 'ai', 'eps', 'svg', 'gif', 'tif', 'tiff', 'bmp', 'heic', 'heif', 'psd'] as const;
const MAX_SIDE = 1400;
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

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

/** What the bytes really are, from their signature. Null when unknown. */
export function sniffFormat(b: Uint8Array): 'pdf' | 'ps' | 'eps-dos' | 'svg' | 'gif' | 'tiff' | 'bmp' | 'heic' | 'psd' | null {
  if (b.length < 12) return null;
  if (ascii(b, 0, 5) === '%PDF-') return 'pdf';
  if (ascii(b, 0, 4) === '%!PS') return 'ps';
  if (startsWith(b, [0xc5, 0xd0, 0xd3, 0xc6])) return 'eps-dos';
  if (ascii(b, 0, 4) === 'GIF8') return 'gif';
  if (startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
  if (ascii(b, 0, 2) === 'BM') return 'bmp';
  if (ascii(b, 0, 4) === '8BPS') return 'psd';
  if (ascii(b, 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(ascii(b, 8, 12))) return 'heic';
  const head = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 4096)).replace(/^\ufeff/, '').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  return null;
}

/** Which converter a file name + real format pair goes to; null = unsupported. */
export function converterFor(filename: string, format: ReturnType<typeof sniffFormat>): 'poppler' | 'ghostscript' | 'svg' | 'imagemagick' | null {
  const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase() ?? '';
  if (ext === 'pdf') return format === 'pdf' ? 'poppler' : null;
  if (ext === 'ai') return format === 'pdf' ? 'poppler' : format === 'ps' ? 'ghostscript' : null;
  if (ext === 'eps') return format === 'ps' || format === 'eps-dos' ? 'ghostscript' : null;
  if (ext === 'svg') return format === 'svg' ? 'svg' : null;
  const want: Record<string, string> = { gif: 'gif', tif: 'tiff', tiff: 'tiff', bmp: 'bmp', heic: 'heic', heif: 'heic', psd: 'psd' };
  return want[ext] && want[ext] === format ? 'imagemagick' : null;
}

let magickBin: string | undefined;
async function magick(): Promise<string> {
  if (!magickBin) magickBin = await run('magick', ['-version'], 10_000).then(() => 'magick', () => 'convert'); // ImageMagick 7, else 6
  return magickBin;
}
const MAGICK_LIMITS = ['-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'disk', '1GiB', '-limit', 'area', '128MP',
  '-limit', 'width', '16KP', '-limit', 'height', '16KP', '-limit', 'time', '90'];

/** Shrinks a PNG so its longest side is at most MAX_SIDE (no-op when already smaller). */
async function fitPng(file: string): Promise<void> {
  await run(await magick(), [...MAGICK_LIMITS, `png:${file}`, '-resize', `${MAX_SIDE}x${MAX_SIDE}>`, '-strip', `png:${file}`], 90_000);
}

async function onePage(file: string): Promise<{ pageCount: number; pages: RenderedPage[] }> {
  const png = new Uint8Array(await readFile(file));
  const size = pngSize(png);
  if (!size) throw new Error('converter produced no image');
  return { pageCount: 1, pages: [{ page: 1, png, ...size }] };
}

/** Renders PDF, AI, EPS, SVG, GIF, TIFF, BMP, HEIC and PSD files (see the module comment). */
export const fileRenderer: FileRenderer = async (bytes, filename, maxPages) => {
  const format = sniffFormat(bytes);
  const conv = converterFor(filename, format);
  if (!conv) return 'unsupported';
  if (conv === 'poppler') return popplerRenderer(bytes, maxPages);
  const dir = await mkdtemp(path.join(tmpdir(), 'rc-preview-'));
  try {
    const input = path.join(dir, 'input');
    const out = path.join(dir, 'page-1.png');
    await writeFile(input, bytes);
    if (conv === 'ghostscript') {
      await run('gs', ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOINTERPOLATE', '-dEPSCrop', '-sDEVICE=png16m', '-r150',
        '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', '-dFirstPage=1', '-dLastPage=1', `-sOutputFile=${out}`, input], 90_000);
    } else if (conv === 'svg') {
      await run('rsvg-convert', ['--format', 'png', '--keep-aspect-ratio', '--width', String(MAX_SIDE), '--output', out, input], 60_000);
    } else {
      const coder = format as string; // forced from the verified signature, never guessed by ImageMagick
      await run(await magick(), [...MAGICK_LIMITS, `${coder}:${input}[0]`, '-auto-orient', '-background', 'none', '-resize', `${MAX_SIDE}x${MAX_SIDE}>`, '-strip', `png:${out}`], 90_000);
    }
    await fitPng(out);
    return await onePage(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

export async function processPreviewQueue(admin: SupabaseClient, render: FileRenderer, limit = 3, maxPages = 20): Promise<PreviewSummary> {
  const { data, error } = await admin.rpc('claim_files_for_preview', { p_limit: limit });
  if (error) throw error;
  const files = (data ?? []) as Claimed[];
  const summary: PreviewSummary = { claimed: files.length, ready: 0, failed: 0 };
  for (const f of files) {
    try {
      const { data: blob, error: dl } = await admin.storage.from('project-files').download(f.object_path);
      if (dl || !blob) throw new Error(`download failed: ${dl?.message ?? 'no data'}`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const result = await render(bytes, f.original_filename, maxPages);
      if (result === 'unsupported') {
        await admin.rpc('record_file_preview', { p_file_id: f.file_id, p_status: 'unsupported', p_detail: 'Not the format its name says' }).throwOnError();
        continue;
      }
      const { pageCount, pages } = result;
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
