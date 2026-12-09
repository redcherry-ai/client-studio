/**
 * Ops worker for the one-server setup (deploy/server.compose.yml). Once a minute it runs
 * whatever is due:
 *   - outbox      every minute   send queued emails (and retries) through the portal
 *   - backup-db   daily 15:30 UTC (03:30 / 04:30 NZ)   encrypted database dump, copied off the server
 *   - backup-files weekly, Sunday 16:00 UTC             encrypted copy of every stored file
 *   - health      hourly at :05  memory, swap, disk and backup age; emails an alert if something is wrong
 *
 *   node --experimental-strip-types workers/ops.ts               # loop
 *   node --experimental-strip-types workers/ops.ts --run <task>  # run one task now (manual or test)
 *
 * Env: APP_INTERNAL_URL (http://app:3000), OUTBOX_DISPATCH_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY,
 *      DATABASE_URL (Supabase session-pooler connection string, for pg_dump),
 *      BACKUP_AGE_RECIPIENT (age public key), BACKUP_S3_ENDPOINT/BUCKET/REGION/ACCESS_KEY_ID/SECRET_ACCESS_KEY,
 *      RESEND_API_KEY + EMAIL_FROM + ALERT_EMAIL (alerts), OPS_STATE_DIR (/var/lib/ops), OPS_TMP_DIR (/tmp/ops)
 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createClient } from '@supabase/supabase-js';
import { backupKey, curlUploadArgs, listAllObjects, pgDumpArgs, s3TargetFromEnv, type FilesManifest } from '../src/lib/ops/backup.ts';
import { checkHealth, shouldAlert } from '../src/lib/ops/health.ts';
import { isDue, minuteKey, type Schedule } from '../src/lib/ops/schedule.ts';

const env = process.env;
const STATE_DIR = env.OPS_STATE_DIR ?? '/var/lib/ops';
const TMP_DIR = env.OPS_TMP_DIR ?? '/tmp/ops';
const s3 = s3TargetFromEnv(env);
const backupsEnabled = Boolean(s3 && env.BACKUP_AGE_RECIPIENT && env.DATABASE_URL);

type State = { lastDbBackup: string | null; lastFilesBackup: string | null; alerts: Record<string, string> };
async function loadState(): Promise<State> {
  try {
    return JSON.parse(await readFile(path.join(STATE_DIR, 'state.json'), 'utf8')) as State;
  } catch {
    return { lastDbBackup: null, lastFilesBackup: null, alerts: {} };
  }
}
async function saveState(s: State) {
  await mkdir(STATE_DIR, { recursive: true });
  await writeFile(path.join(STATE_DIR, 'state.json'), JSON.stringify(s, null, 2));
}

/** Runs a command; resolves with stdout, rejects with stderr. Arguments are never passed through a shell. */
function run(cmd: string, args: string[], opts: { stdin?: NodeJS.ReadableStream; stdoutFile?: string } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [opts.stdin ? 'pipe' : 'ignore', opts.stdoutFile ? 'pipe' : 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    if (opts.stdin) opts.stdin.pipe(p.stdin!);
    if (opts.stdoutFile) p.stdout!.pipe(createWriteStream(opts.stdoutFile));
    else p.stdout!.on('data', (d) => (out += d));
    p.stderr!.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.trim().slice(0, 500)}`))));
  });
}

/** `producer | age -r <recipient> > file`, failing if either side fails. */
async function encryptTo(file: string, producer: { cmd: string; args: string[] }) {
  const prod = spawn(producer.cmd, producer.args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let prodErr = '';
  prod.stderr.on('data', (d) => (prodErr += d));
  const prodDone = new Promise<void>((res, rej) => {
    prod.on('error', rej);
    prod.on('close', (code) => (code === 0 ? res() : rej(new Error(`${producer.cmd} exited ${code}: ${prodErr.trim().slice(0, 500)}`))));
  });
  await Promise.all([prodDone, run('age', ['--encrypt', '--recipient', env.BACKUP_AGE_RECIPIENT!, '--output', file], { stdin: prod.stdout })]);
}

async function upload(file: string, key: string) {
  await run('curl', curlUploadArgs(s3!, key, file));
}

async function sendAlert(subject: string, text: string) {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL || !env.EMAIL_FROM) {
    console.error(`[ops] ALERT (no email configured): ${subject} — ${text}`);
    return;
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [env.ALERT_EMAIL], subject: `Client Studio server: ${subject}`, text }),
  });
  if (!r.ok) console.error(`[ops] alert email failed: ${r.status} ${await r.text()}`);
}

const tasks: Record<string, { schedule: Schedule; run: (s: State) => Promise<void> }> = {
  outbox: {
    schedule: { every: 'minute' },
    async run() {
      const r = await fetch(`${env.APP_INTERNAL_URL ?? 'http://app:3000'}/api/outbox/dispatch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OUTBOX_DISPATCH_SECRET}` },
      });
      if (!r.ok) throw new Error(`outbox dispatch returned ${r.status}`);
    },
  },
  'backup-db': {
    schedule: { every: 'day', hour: 15, minute: 30 },
    async run(state) {
      if (!backupsEnabled) return;
      const now = new Date();
      const key = backupKey('db', now);
      await mkdir(TMP_DIR, { recursive: true });
      const file = path.join(TMP_DIR, path.basename(key));
      try {
        await encryptTo(file, { cmd: 'pg_dump', args: [...pgDumpArgs(), `--dbname=${env.DATABASE_URL}`] });
        await upload(file, key);
      } finally {
        await rm(file, { force: true });
      }
      state.lastDbBackup = now.toISOString();
      console.log(`[ops] database backup uploaded: ${key}`);
    },
  },
  'backup-files': {
    schedule: { every: 'week', weekday: 0, hour: 16, minute: 0 },
    async run(state) {
      if (!backupsEnabled) return;
      const now = new Date();
      const key = backupKey('files', now);
      const dir = path.join(TMP_DIR, 'files');
      const file = path.join(TMP_DIR, path.basename(key));
      const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
      await rm(dir, { recursive: true, force: true });
      const manifest: FilesManifest = { createdAt: now.toISOString(), objects: [] };
      try {
        const { data: buckets, error } = await admin.storage.listBuckets();
        if (error) throw new Error(`Listing buckets: ${error.message}`);
        for (const b of buckets ?? []) {
          for (const obj of await listAllObjects(admin, b.id)) {
            const { data, error: dl } = await admin.storage.from(b.id).download(obj.path);
            if (dl || !data) throw new Error(`Downloading ${b.id}/${obj.path}: ${dl?.message}`);
            const dest = path.join(dir, 'objects', b.id, obj.path);
            await mkdir(path.dirname(dest), { recursive: true });
            await pipeline(data.stream() as unknown as NodeJS.ReadableStream, createWriteStream(dest));
            manifest.objects.push({ bucket: b.id, path: obj.path, contentType: obj.contentType, bytes: data.size });
          }
        }
        await mkdir(dir, { recursive: true });
        await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
        await encryptTo(file, { cmd: 'tar', args: ['-C', dir, '-cf', '-', '.'] });
        await upload(file, key);
      } finally {
        await rm(dir, { recursive: true, force: true });
        await rm(file, { force: true });
      }
      state.lastFilesBackup = now.toISOString();
      console.log(`[ops] file backup uploaded: ${key} (${manifest.objects.length} files)`);
    },
  },
  health: {
    schedule: { every: 'hour', minute: 5 },
    async run(state) {
      const now = new Date();
      const problems = checkHealth({
        now,
        meminfo: await readFile('/proc/meminfo', 'utf8'),
        df: await run('df', ['-Pk', '/']),
        lastDbBackup: state.lastDbBackup,
        lastFilesBackup: state.lastFilesBackup,
        backupsEnabled,
      });
      for (const p of problems) {
        if (!shouldAlert(state.alerts[p.key], now)) continue;
        await sendAlert(p.message.split(/[.:]/)[0], p.message);
        state.alerts[p.key] = now.toISOString();
      }
      if (problems.length === 0) console.log('[ops] health ok');
    },
  },
};

async function runTask(name: string, state: State) {
  try {
    await tasks[name].run(state);
  } catch (e) {
    console.error(`[ops] ${name} failed:`, e);
    if (name.startsWith('backup') && shouldAlert(state.alerts[`${name}-failed`], new Date(), 1)) {
      await sendAlert(`${name} failed`, `The ${name} task failed: ${(e as Error).message}`);
      state.alerts[`${name}-failed`] = new Date().toISOString();
    }
    if (process.argv.includes('--run')) process.exitCode = 1;
  } finally {
    await saveState(state);
  }
}

const only = process.argv[process.argv.indexOf('--run') + 1];
if (process.argv.includes('--run')) {
  if (!tasks[only]) {
    console.error(`Unknown task "${only}". Tasks: ${Object.keys(tasks).join(', ')}`);
    process.exit(2);
  }
  await runTask(only, await loadState());
} else {
  console.log(`[ops] started; backups ${backupsEnabled ? 'on' : 'OFF (BACKUP_* settings missing)'}`);
  const state = await loadState(); // one shared copy, so concurrent tasks never overwrite each other's updates
  let last = '';
  const running = new Set<string>();
  setInterval(async () => {
    const now = new Date();
    const k = minuteKey(now);
    if (k === last) return;
    last = k;
    for (const [name, t] of Object.entries(tasks)) {
      if (!isDue(t.schedule, now) || running.has(name)) continue; // a long backup never overlaps itself
      running.add(name);
      void runTask(name, state).finally(() => running.delete(name));
    }
  }, 15_000);
}
