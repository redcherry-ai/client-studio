/** Helpers for the portal's TXT/CSV preview. Pure apart from readTextHead. */

export const TEXT_PREVIEW_MAX_BYTES = 256 * 1024;

/** Reads at most `maxBytes` from a URL (asks for a byte range, and stops reading regardless). */
export async function readTextHead(url: string, maxBytes = TEXT_PREVIEW_MAX_BYTES): Promise<{ text: string; truncated: boolean } | null> {
  const res = await fetch(url, { headers: { Range: `bytes=0-${maxBytes}` }, cache: 'no-store' });
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.length;
  }
  await reader.cancel().catch(() => {});
  return decodeHead(concat(chunks), maxBytes);
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Decodes UTF-8 (invalid bytes become �), keeping whole lines when cut short. */
export function decodeHead(bytes: Uint8Array, maxBytes = TEXT_PREVIEW_MAX_BYTES): { text: string; truncated: boolean } {
  const truncated = bytes.length > maxBytes;
  let text = new TextDecoder('utf-8', { fatal: false }).decode(truncated ? bytes.subarray(0, maxBytes) : bytes);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (truncated) {
    const lastBreak = text.lastIndexOf('\n');
    if (lastBreak > 0) text = text.slice(0, lastBreak);
  }
  return { text, truncated };
}

/** Minimal RFC 4180 parser (quoted fields, doubled quotes, CRLF). Stops after `maxRows`. */
export function parseCsv(text: string, maxRows = 500): { rows: string[][]; more: boolean } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const delimiter = guessDelimiter(text);
  const endRow = () => { row.push(field); rows.push(row); row = []; field = ''; };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === delimiter) { row.push(field); field = ''; i++; continue; }
    if (c === '\r' && text[i + 1] === '\n') { i++; continue; }
    if (c === '\n') {
      endRow(); i++;
      if (rows.length >= maxRows) return { rows, more: i < text.length };
      continue;
    }
    field += c; i++;
  }
  if (field !== '' || row.length > 0) endRow();
  return { rows, more: false };
}

/** Comma unless the first line clearly uses semicolons or tabs (common in Excel exports). */
function guessDelimiter(text: string): string {
  const first = text.slice(0, text.indexOf('\n') >= 0 ? text.indexOf('\n') : text.length);
  const count = (d: string) => first.split(d).length - 1;
  const [best] = ([',', ';', '\t'] as const).map((d) => [d, count(d)] as const).sort((a, b) => b[1] - a[1]);
  return best[1] > 0 ? best[0] : ',';
}
