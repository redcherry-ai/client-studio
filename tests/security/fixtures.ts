/**
 * Test fixtures for the security acceptance suite.
 *
 * Builds two unrelated demonstration organisations ("Alpha Demo" and
 * "Bravo Demo") against the LOCAL Supabase stack, using only fictional
 * people at example.com. Never point this at a hosted project with real data.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  try {
    for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].replace(/^"|"$/g, '');
    }
  } catch {
    /* fall through to process.env */
  }
  return { ...env, ...(process.env as Record<string, string>) };
}

const env = loadEnv();
export const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
export const PUBLISHABLE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = env.SUPABASE_SECRET_KEY;

if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  throw new Error('Run `npm run db:start` and `node scripts/write-local-env.mjs` first.');
}
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(SUPABASE_URL)) {
  throw new Error('Security fixtures refuse to run against a non-local Supabase URL.');
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export const service = createClient(SUPABASE_URL, SECRET_KEY, noSession);
export const anonClient = () => createClient(SUPABASE_URL, PUBLISHABLE_KEY, noSession);

export const RUN = randomBytes(4).toString('hex');
export const PASSWORD = 'Correct-Horse-Battery-9';

export type TestUser = { id: string; email: string; client: SupabaseClient };

export async function createUser(label: string, opts: { admin?: boolean } = {}): Promise<TestUser> {
  const email = `${label}.${RUN}@example.com`;
  const { data, error } = await service.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (error) throw error;
  const id = data.user!.id;
  if (opts.admin) {
    const { error: e } = await service.from('profiles').update({ is_admin: true }).eq('id', id);
    if (e) throw e;
  }
  return { id, email, client: await signIn(email) };
}

export async function signIn(email: string, password = PASSWORD): Promise<SupabaseClient> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

export async function must<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest();
export const hexHash = (s: string) => '\\x' + sha256(s).toString('hex');

/** Simulates the outbox dispatcher minting a token for an invitation. */
export async function mintInvitationToken(invitationId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const rows = await must(service.rpc('mint_invitation_token', {
    p_invitation_id: invitationId,
    p_token_hash: hexHash(token),
  }));
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('mint failed');
  return token;
}

// ---------------------------------------------------------------- TOTP (RFC 6238)
function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of input.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, '0');
}

// ---------------------------------------------------------------- world
export type World = Awaited<ReturnType<typeof buildWorld>>;

async function insertOne<T = Record<string, unknown>>(table: string, row: Record<string, unknown>): Promise<T> {
  return must(service.from(table).insert(row).select().single()) as Promise<T>;
}

async function availableProof(orgId: string, projectId: string, uploadedBy: string, name: string) {
  const id = randomUUID();
  return insertOne<{ id: string }>('project_files', {
    id,
    organisation_id: orgId,
    project_id: projectId,
    uploaded_by: uploadedBy,
    category: 'proof',
    bucket: 'project-files',
    object_path: `${orgId}/${id}/${name}`,
    original_filename: name,
    mime_type: 'application/pdf',
    size_bytes: 1234,
    sha256: createHash('sha256').update(name).digest('hex'),
    status: 'available',
    scan_status: 'clean',
  });
}

export async function buildWorld() {
  const admin = await createUser('rc-admin', { admin: true });

  const orgA = await insertOne<{ id: string }>('organisations', { name: `Alpha Demo ${RUN}`, slug: `alpha-${RUN}` });
  const orgB = await insertOne<{ id: string }>('organisations', { name: `Bravo Demo ${RUN}`, slug: `bravo-${RUN}` });

  const managerA = await createUser('manager-a');
  const contributorA = await createUser('contributor-a');
  const approverA = await createUser('approver-a');
  const managerB = await createUser('manager-b');
  const approverB = await createUser('approver-b');

  const member = (org: string, u: TestUser, role: string) =>
    insertOne('organisation_memberships', { organisation_id: org, user_id: u.id, role });
  await member(orgA.id, managerA, 'client_manager');
  await member(orgA.id, contributorA, 'client_contributor');
  await member(orgA.id, approverA, 'client_manager');
  await member(orgB.id, managerB, 'client_manager');
  await member(orgB.id, approverB, 'client_contributor');

  const project = (org: string, title: string) =>
    insertOne<{ id: string; organisation_id: string }>('projects', { organisation_id: org, title, created_by: admin.id });
  const projA1 = await project(orgA.id, 'Alpha brochure');
  const projA2 = await project(orgA.id, 'Alpha confidential rebrand');
  const projB1 = await project(orgB.id, 'Bravo signage');

  await insertOne('project_memberships', { project_id: projA1.id, organisation_id: orgA.id, user_id: contributorA.id });
  await insertOne('project_memberships', { project_id: projB1.id, organisation_id: orgB.id, user_id: approverB.id });

  const fileA1 = await availableProof(orgA.id, projA1.id, admin.id, 'alpha-brochure-v1.pdf');
  const fileA2 = await availableProof(orgA.id, projA2.id, admin.id, 'alpha-rebrand-v1.pdf');
  const fileB1 = await availableProof(orgB.id, projB1.id, admin.id, 'bravo-signage-v1.pdf');

  const version = (org: string, proj: string, file: string, n: number, status: string) =>
    insertOne<{ id: string }>('artwork_versions', {
      organisation_id: org, project_id: proj, version_number: n, file_id: file, status, created_by: admin.id,
      published_at: status === 'published' ? new Date().toISOString() : null,
    });
  const verA1 = await version(orgA.id, projA1.id, fileA1.id, 1, 'published');
  const verA2 = await version(orgA.id, projA2.id, fileA2.id, 1, 'published');
  const verB1 = await version(orgB.id, projB1.id, fileB1.id, 1, 'published');

  // Approval authority: approverA org-wide in A; approverB only for projB1.
  const permA = await insertOne<{ id: string }>('artwork_approval_permissions', {
    organisation_id: orgA.id, user_id: approverA.id, granted_by: admin.id,
  });
  await insertOne('artwork_approval_permissions', {
    organisation_id: orgB.id, user_id: approverB.id, project_id: projB1.id, granted_by: admin.id,
  });

  const msgA1 = await insertOne<{ id: string }>('project_messages', {
    organisation_id: orgA.id, project_id: projA1.id, author_id: admin.id, body: 'Proof v1 attached', idempotency_key: randomUUID(),
  });
  await insertOne('project_messages', {
    organisation_id: orgB.id, project_id: projB1.id, author_id: admin.id, body: 'Bravo message', idempotency_key: randomUUID(),
  });
  await insertOne('internal_notes', { organisation_id: orgA.id, project_id: projA1.id, author_id: admin.id, body: 'Margin is thin on this job' });
  await insertOne('artwork_feedback', {
    organisation_id: orgA.id, project_id: projA1.id, artwork_version_id: verA1.id, author_id: managerA.id,
    kind: 'comment', body: 'Logo bigger please', idempotency_key: randomUUID(),
  });
  await insertOne('job_requests', {
    organisation_id: orgA.id, submitted_by: managerA.id, title: 'Alpha poster', idempotency_key: randomUUID(),
  });

  return {
    admin, orgA, orgB, managerA, contributorA, approverA, managerB, approverB,
    projA1, projA2, projB1, fileA1, fileA2, fileB1, verA1, verA2, verB1, permA, msgA1,
  };
}
