import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RENDERED_PREVIEW_EXTENSIONS, isRenderedPreview, isViewable } from '../files/types';
import { RENDERED_EXTENSIONS, converterFor, fileRenderer, pngSize, sniffFormat } from './previews';

const dir = mkdtempSync(path.join(tmpdir(), 'rc-preview-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const enc = (s: string) => new TextEncoder().encode(s);

/** A real 64×40 image in the given format, made with the local ImageMagick. */
function image(fmt: string): Uint8Array {
  const out = path.join(dir, `img.${fmt}`);
  execFileSync('convert', ['-size', '64x40', 'gradient:red-blue', `${fmt}:${out}`]);
  return new Uint8Array(readFileSync(out));
}

const EPS = `%!PS-Adobe-3.0 EPSF-3.0
%%BoundingBox: 0 0 120 60
0.8 0.1 0.1 setrgbcolor 10 10 100 40 rectfill
showpage
%%EOF
`;
const SVG = `<?xml version="1.0"?>
<!-- logo -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#b00"/></svg>`;

describe('preview formats', () => {
  it('the worker and portal agree on which types get preview pages', () => {
    expect([...RENDERED_EXTENSIONS]).toEqual([...RENDERED_PREVIEW_EXTENSIONS]);
    const sql = readFileSync('supabase/migrations/20261214000100_previews_design_files.sql', 'utf8');
    for (const ext of RENDERED_EXTENSIONS) expect(sql).toContain(`'${ext}'`);
    expect(isRenderedPreview('Logo.EPS')).toBe(true);
    expect(isViewable('photo.JPG') && isViewable('notes.txt') && isViewable('brand.psd')).toBe(true);
    expect(isViewable('report.docx') || isViewable('layout.indd') || isViewable('evil.html')).toBe(false);
  });

  it('identifies files by signature, not name', () => {
    expect(sniffFormat(enc('%PDF-1.7\n%âãÏÓ\n'))).toBe('pdf');
    expect(sniffFormat(enc(EPS))).toBe('ps');
    expect(sniffFormat(enc(SVG))).toBe('svg');
    expect(sniffFormat(image('gif'))).toBe('gif');
    expect(sniffFormat(image('tiff'))).toBe('tiff');
    expect(sniffFormat(image('bmp'))).toBe('bmp');
    expect(sniffFormat(image('psd'))).toBe('psd');
    expect(sniffFormat(enc('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(sniffFormat(image('png'))).toBeNull();
  });

  it('only routes a file to a converter when its name and real format agree', () => {
    expect(converterFor('a.pdf', 'pdf')).toBe('poppler');
    expect(converterFor('a.ai', 'pdf')).toBe('poppler');
    expect(converterFor('a.ai', 'ps')).toBe('ghostscript');
    expect(converterFor('a.eps', 'eps-dos')).toBe('ghostscript');
    expect(converterFor('a.svg', 'svg')).toBe('svg');
    expect(converterFor('a.tif', 'tiff')).toBe('imagemagick');
    expect(converterFor('a.heif', 'heic')).toBe('imagemagick');
    // disguised files are refused
    expect(converterFor('a.gif', 'svg')).toBeNull();
    expect(converterFor('a.eps', 'pdf')).toBeNull();
    expect(converterFor('a.svg', 'ps')).toBeNull();
    expect(converterFor('a.psd', null)).toBeNull();
    expect(converterFor('a.docx', 'pdf')).toBeNull();
  });
});

describe('fileRenderer (real converters)', () => {
  const cases: Array<[string, () => Uint8Array]> = [
    ['logo.eps', () => enc(EPS)],
    ['logo.svg', () => enc(SVG)],
    ['anim.gif', () => image('gif')],
    ['scan.tiff', () => image('tiff')],
    ['old.bmp', () => image('bmp')],
    ['layers.psd', () => image('psd')],
  ];
  for (const [name, make] of cases) {
    it(`renders ${name} to one PNG page`, async () => {
      const r = await fileRenderer(make(), name, 20);
      expect(r).not.toBe('unsupported');
      if (r === 'unsupported') return;
      expect(r.pageCount).toBe(1);
      expect(r.pages).toHaveLength(1);
      const size = pngSize(r.pages[0].png);
      expect(size).not.toBeNull();
      expect(Math.max(size!.width, size!.height)).toBeLessThanOrEqual(1400);
      expect(size!.width).toBeGreaterThan(size!.height); // every fixture is landscape
    }, 60_000);
  }

  it('marks a disguised or unknown file unsupported without running a converter', async () => {
    expect(await fileRenderer(enc(SVG), 'logo.gif', 20)).toBe('unsupported');
    expect(await fileRenderer(image('png'), 'photo.heic', 20)).toBe('unsupported');
    expect(await fileRenderer(enc('%!PS\n(%pipe%id) (w) file\n'), 'trap.svg', 20)).toBe('unsupported');
  });

  it('Ghostscript runs with -dSAFER: a PostScript file cannot read local files', async () => {
    const ps = `%!PS-Adobe-3.0 EPSF-3.0
%%BoundingBox: 0 0 100 100
(/etc/passwd) (r) file closefile
0 0 100 100 rectfill showpage
`;
    await expect(fileRenderer(enc(ps), 'sneaky.eps', 20)).rejects.toThrow();
  });
});
