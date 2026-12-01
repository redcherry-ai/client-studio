import { describe, expect, it } from 'vitest';
import { releaseContentType } from './worker';

describe('release content type (safe image previews)', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
  const html = new TextEncoder().encode('<html><script>alert(1)</script>');
  it('accepts real images and fixes their content type', () => {
    expect(releaseContentType('a.PNG', png)).toBe('image/png');
    expect(releaseContentType('a.jpeg', jpg)).toBe('image/jpeg');
    expect(releaseContentType('a.webp', webp)).toBe('image/webp');
  });
  it('rejects disguised files', () => {
    expect(releaseContentType('evil.png', html)).toBeNull();
    expect(releaseContentType('evil.jpg', png)).toBeNull();
  });
  it('stores everything else as an opaque download', () => {
    expect(releaseContentType('brief.pdf', html)).toBe('application/octet-stream');
  });
});
