#!/usr/bin/env node
/**
 * Set the per-file upload limit on both private buckets.
 *
 *   node --env-file=.env.local scripts/set-upload-limit.mjs --mb 100
 *
 * Free plan maximum is 50 MB. Before using 100 MB on a hosted project:
 *   1. upgrade the project to Supabase Pro;
 *   2. Dashboard → Storage → Settings → global file size limit ≥ 100 MB;
 *   3. run this script (updates both buckets AND the validated app setting);
 *   4. set NEXT_PUBLIC_MAX_UPLOAD_MB=100 in Vercel and redeploy.
 */
import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { mb: { type: 'string' } } });
const mb = Number(values.mb);
if (!Number.isInteger(mb) || mb < 1 || mb > 100) {
  console.error('Usage: set-upload-limit.mjs --mb <1-100>');
  process.exit(1);
}
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { error: settingError } = await db.from('app_settings').update({ max_upload_bytes: mb * 1024 * 1024, updated_at: new Date().toISOString() }).eq('id', true);
if (settingError) { console.error(`app setting: ${settingError.message}`); process.exit(1); }
console.log(`app setting: max upload ${mb} MB`);
for (const id of ['quarantine', 'project-files']) {
  const { error } = await db.storage.updateBucket(id, { public: false, fileSizeLimit: mb * 1024 * 1024 });
  if (error) { console.error(`${id}: ${error.message}`); process.exit(1); }
  console.log(`${id}: limit set to ${mb} MB (private)`);
}
