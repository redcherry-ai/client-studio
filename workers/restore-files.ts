/**
 * Restore a file backup made by the ops worker: every object goes back into its bucket
 * with its original content type.
 *
 *   age --decrypt --identity <key> --output files.tar <backup.tar.age>
 *   mkdir restore && tar -C restore -xf files.tar
 *   node --experimental-strip-types workers/restore-files.ts restore
 *
 * Env: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY of the TARGET project. Existing objects
 * with the same path are overwritten. Restore the database first (deploy/ops/restore-db.sh).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type { FilesManifest } from '../src/lib/ops/backup.ts';

const root = process.argv[2];
if (!root || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error('usage: node --experimental-strip-types workers/restore-files.ts <extracted-backup-dir> (needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY)');
  process.exit(2);
}
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8')) as FilesManifest;

let restored = 0;
let failed = 0;
for (const o of manifest.objects) {
  const bytes = await readFile(path.join(root, 'objects', o.bucket, ...o.path.split('/')));
  const { error } = await admin.storage.from(o.bucket).upload(o.path, bytes, { upsert: true, contentType: o.contentType });
  if (error) {
    failed++;
    console.error(`[restore] ${o.bucket}/${o.path}: ${error.message}`);
  } else restored++;
}
console.log(`[restore] ${restored} of ${manifest.objects.length} files restored (backup made ${manifest.createdAt}), ${failed} failed`);
if (failed) process.exitCode = 1;
