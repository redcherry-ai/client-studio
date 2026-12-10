import { describe, expect, it } from 'vitest';
import { decodeHead, parseCsv } from './text-preview';

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, embedded commas and newlines, and CRLF', () => {
    const { rows, more } = parseCsv('name,note\r\n"Tūī, Coffee","Said ""hi""\nthen left"\r\nSam,\n');
    expect(rows).toEqual([['name', 'note'], ['Tūī, Coffee', 'Said "hi"\nthen left'], ['Sam', '']]);
    expect(more).toBe(false);
  });
  it('detects semicolon and tab delimiters', () => {
    expect(parseCsv('a;b\n1;2').rows).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2').rows).toEqual([['a', 'b'], ['1', '2']]);
  });
  it('stops after the row limit and says there is more', () => {
    const { rows, more } = parseCsv('1\n2\n3\n4\n', 2);
    expect(rows).toEqual([['1'], ['2']]);
    expect(more).toBe(true);
  });
});

describe('decodeHead', () => {
  it('drops a BOM, replaces invalid bytes and cuts at a whole line when truncated', () => {
    expect(decodeHead(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69])).text).toBe('hi');
    expect(decodeHead(new Uint8Array([0x61, 0xff, 0x62])).text).toBe('a�b');
    const cut = decodeHead(new TextEncoder().encode('line one\nline two\nline three'), 12);
    expect(cut).toEqual({ text: 'line one', truncated: true });
  });
});
