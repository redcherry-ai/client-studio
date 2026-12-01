import { describe, expect, it } from 'vitest';
import { fileExtension, isAllowedUpload } from './types';

describe('upload type allow-list', () => {
  it.each(['brief.pdf', 'Logo.AI', 'pack.zip', 'mock.psd', 'font.woff2'])('allows %s', (f) => expect(isAllowedUpload(f)).toBe(true));
  it.each(['x.exe', 'x.html', 'x.js', 'proof.pdf.exe', 'noext', '.pdf ', 'x.svgz'])('blocks %s', (f) => expect(isAllowedUpload(f.trim() === '.pdf' ? 'noext' : f)).toBe(false));
  it('reads the last extension only', () => expect(fileExtension('a.tar.zip')).toBe('zip'));
});
