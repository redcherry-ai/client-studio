'use client';

import { useState } from 'react';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import { formatBytes } from '@/lib/labels';
import { buttonStyles, cn } from './ui';

type Entry = { id: string; name: string; size: number; url: string };
type Response = {
  parts?: Array<{ filename: string; manifest: string; files: Entry[] }>;
  excluded?: number; total_bytes?: number; error?: string; message?: string;
};

/** Build one ZIP in the browser from signed links (stored, not recompressed: design files are already compressed). */
async function buildZip(files: Entry[], manifest: string, onFile: (n: number) => void): Promise<Blob> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, data) => { if (err) failed = err; else chunks.push(data as Uint8Array<ArrayBuffer>); });
  const add = (name: string, bytes: Uint8Array) => { const f = new ZipPassThrough(name); zip.add(f); f.push(bytes, true); };
  add('MANIFEST.txt', strToU8(manifest));
  for (const [i, f] of files.entries()) {
    const res = await fetch(f.url, { credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not fetch ${f.name}`);
    add(f.name, new Uint8Array(await res.arrayBuffer()));
    onFile(i + 1);
  }
  zip.end();
  if (failed) throw failed;
  return new Blob(chunks, { type: 'application/zip' });
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  // The temporary in-browser copy is released straight after the save starts.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function BundleDownload({ projectId, fileIds, label = 'Download all as ZIP' }: { projectId: string; fileIds: string[]; label?: string }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState<Entry[] | null>(null);
  if (fileIds.length < 2) return null;

  async function run() {
    setBusy(true); setFallback(null); setStatus('Checking files…');
    try {
      const res = await fetch(`/api/projects/${projectId}/bundle`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fileIds }),
      });
      const body = (await res.json()) as Response;
      if (!res.ok || !body.parts) { setStatus(body.message ?? 'The files could not be prepared.'); return; }
      for (const [i, part] of body.parts.entries()) {
        const total = part.files.length;
        try {
          const blob = await buildZip(part.files, part.manifest, (n) => setStatus(`Preparing ${body.parts!.length > 1 ? `ZIP ${i + 1} of ${body.parts!.length}: ` : ''}${n} of ${total} files…`));
          save(blob, part.filename);
        } catch {
          setFallback(part.files);
          setStatus('The ZIP could not be built in this browser. Download the files one by one below.');
          return;
        }
      }
      setStatus(`Done: ${body.parts.length > 1 ? `${body.parts.length} ZIP files` : 'ZIP file'} saved (${formatBytes(body.total_bytes)}).${body.excluded ? ` ${body.excluded} file${body.excluded === 1 ? ' was' : 's were'} left out because ${body.excluded === 1 ? 'it is' : 'they are'} not available yet.` : ''}`);
    } catch {
      setStatus('The files could not be prepared. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2" data-testid="bundle-download">
      <button type="button" onClick={run} disabled={busy} className={cn(buttonStyles.secondary, 'text-sm')}>{busy ? 'Preparing…' : label}</button>
      {status && <p role="status" className="text-sm text-ink-soft">{status}</p>}
      {fallback && (
        <ul className="space-y-1 text-sm">
          {fallback.map((f) => <li key={f.id}><a className="text-cherry-700 hover:underline" href={`/api/files/${f.id}/download`}>{f.name}</a> <span className="text-ink-faint">{formatBytes(f.size)}</span></li>)}
        </ul>
      )}
    </div>
  );
}
