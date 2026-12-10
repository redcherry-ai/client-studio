/**
 * Standalone malware-scan worker (decision #2: own ClamAV).
 * Runs on the scanning host beside clamd; polls Supabase for quarantined files.
 *
 *   node --experimental-strip-types workers/scan-worker.ts            # loop
 *   node --experimental-strip-types workers/scan-worker.ts --once     # single pass
 *
 * Also renders private previews of released PDFs, AI, EPS, SVG, GIF, TIFF, BMP, HEIC and PSD files
 * (needs poppler-utils, ghostscript, rsvg-convert and ImageMagick; see src/lib/scanning/previews.ts).
 *
 * Env: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, CLAMD_HOST (127.0.0.1), CLAMD_PORT (3310), SCAN_INTERVAL_MS (10000),
 *      PREVIEW_MAX_PAGES (20; 0 turns page previews off)
 *      APP_URL + OUTBOX_DISPATCH_SECRET (optional): after releasing or rejecting files, ask the
 *      app to send the resulting emails straight away instead of waiting for the schedule.
 */
import { createClient } from '@supabase/supabase-js';
import { clamdScanner } from '../src/lib/scanning/clamd.ts';
import { cleanupAbandonedUploads, processScanQueue } from '../src/lib/scanning/worker.ts';
import { fileRenderer, processPreviewQueue } from '../src/lib/scanning/previews.ts';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY are required');
  process.exit(1);
}
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const scanner = clamdScanner(process.env.CLAMD_HOST ?? '127.0.0.1', Number(process.env.CLAMD_PORT ?? 3310));
const interval = Number(process.env.SCAN_INTERVAL_MS ?? 10_000);
const once = process.argv.includes('--once');
const previewPages = Number(process.env.PREVIEW_MAX_PAGES ?? 20);

async function kickEmail() {
  const app = process.env.APP_URL;
  const secret = process.env.OUTBOX_DISPATCH_SECRET;
  if (!app || !secret) return;
  try {
    await fetch(`${app}/api/outbox/dispatch`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } });
  } catch (e) {
    console.error('[scan] could not prompt email dispatch; the scheduled run will send it', e);
  }
}

let lastCleanup = 0;
async function tick() {
  if (Date.now() - lastCleanup > 15 * 60_000) {
    lastCleanup = Date.now();
    const n = await cleanupAbandonedUploads(admin);
    if (n) console.log(`[scan] removed ${n} abandoned upload(s)`);
  }
  if (!(await scanner.ping())) {
    console.error('[scan] clamd not reachable — nothing will be released until it is');
    return;
  }
  let total = 0;
  let notify = false;
  for (;;) {
    const s = await processScanQueue(admin, scanner, 5);
    total += s.claimed;
    notify ||= s.released + s.infected > 0;
    if (s.claimed) console.log(`[scan] ${JSON.stringify(s)}`);
    if (s.claimed < 5) break;
  }
  if (notify) await kickEmail();
  if (previewPages > 0) {
    for (;;) {
      const p = await processPreviewQueue(admin, fileRenderer, 3, previewPages);
      if (p.claimed) console.log(`[preview] ${JSON.stringify(p)}`);
      if (p.claimed < 3) break;
    }
  }
  return total;
}

if (once) {
  await tick();
} else {
  console.log(`[scan] worker started, polling every ${interval} ms`);
  for (;;) {
    try { await tick(); } catch (e) { console.error('[scan] tick failed', e); }
    await new Promise((r) => setTimeout(r, interval));
  }
}
