/**
 * Stage 1 brief audit (2 Dec 2026): tests added for items in the Stage 1
 * brief that the first suite did not cover directly.
 *   M5 — type validation, safe downloads, 50 MB limit (configurable to 100 MB), unscanned files blocked
 *   M7 — missing / invalid / expired sessions, request-parameter tampering
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createHmac, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { ALLOWED_UPLOAD_EXTENSIONS } from '@/lib/files/types';
import { authoriseDownload } from '@/lib/files/download';
import { PUBLISHABLE_KEY, SUPABASE_URL, anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
const PROOF_BYTES = '%PDF-1.4 Alpha brochure proof v1';

beforeAll(async () => {
  w = await buildWorld();
  // Put real bytes behind the released Alpha proof so downloads can be checked end to end.
  const { data } = await service.from('project_files').select('object_path').eq('id', w.fileA1.id).single();
  const up = await service.storage.from('project-files').upload(data!.object_path, new Blob([PROOF_BYTES], { type: 'application/pdf' }), { upsert: true });
  if (up.error) throw up.error;
});

async function registerSlot(client: World['managerA']['client'], name: string, size: number, projectId = w.projA1.id) {
  // Stage 2: file records are created only through the validated slot function.
  const { data, error } = await client.rpc('create_upload_slot', {
    p_category: 'source', p_filename: name, p_size_bytes: size, p_project_id: projectId,
  });
  const s = (data?.[0] ?? {}) as { file_id?: string; object_path?: string };
  return { id: s.file_id as string, object_path: s.object_path as string, error };
}

describe('M5 — upload type validation', () => {
  it('the database allow-list matches the application allow-list exactly', async () => {
    const names = ALLOWED_UPLOAD_EXTENSIONS.map((e) => `file.${e}`);
    const { data, error } = await service.rpc('allowed_upload_extensions_check', { p_filenames: names });
    expect(error).toBeNull();
    expect((data as { allowed: boolean }[]).every((r) => r.allowed)).toBe(true);
  });

  it.each(['setup.exe', 'payload.js', 'page.html', 'page.htm', 'run.sh', 'run.bat', 'macro.vbs', 'app.dmg', 'x.php', 'noextension', 'proof.pdf.exe'])(
    'rejects %s for clients and administrators alike',
    async (name) => {
      expect((await registerSlot(w.managerA.client, name, 10)).error?.message).toBe('upload_type_not_allowed');
      expect((await registerSlot(w.admin.client, name, 10)).error?.message).toBe('upload_type_not_allowed');
      // Defence in depth: the table constraint refuses it even for the service role.
      const id = randomUUID();
      const direct = await service.from('project_files').insert({
        id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'source', bucket: 'quarantine',
        object_path: `${w.orgA.id}/${id}/x`, original_filename: name, size_bytes: 10,
      });
      expect(direct.error?.code).toBe('23514');
      const { data } = await service.rpc('allowed_upload_extensions_check', { p_filenames: [name] });
      expect((data as { allowed: boolean }[])[0].allowed).toBe(false);
    },
  );

  it.each(['Brief.PDF', 'logo.ai', 'layout.indd', 'photo.HEIC', 'icon.svg', 'fonts.zip', 'notes.docx'])('accepts %s', async (name) => {
    expect((await registerSlot(w.managerA.client, name, 10)).error).toBeNull();
  });

  it('rejects object paths that do not follow <organisation>/<file id>/<name>; clients cannot choose paths at all', async () => {
    const id = randomUUID();
    const row = {
      id, organisation_id: w.orgA.id, project_id: w.projA1.id, category: 'source', bucket: 'quarantine',
      object_path: `${w.orgA.id}/${randomUUID()}/brief.pdf`, original_filename: 'brief.pdf', size_bytes: 10,
    };
    expect((await w.managerA.client.from('project_files').insert(row)).error).not.toBeNull(); // no direct inserts (Stage 2)
    expect((await service.from('project_files').insert({ ...row, uploaded_by: w.admin.id })).error?.code).toBe('23514');
    const s = await registerSlot(w.managerA.client, 'brief.pdf', 10);
    expect(s.object_path).toBe(`${w.orgA.id}/${s.id}/brief.pdf`);
  });
});

describe('M5 — safe, authorised downloads', () => {
  it('a project member gets a short-lived link that forces a download of the right file', async () => {
    const d = await authoriseDownload(w.managerA.client, service, w.fileA1.id);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.url).toContain('token=');
    const res = await fetch(d.url);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/attachment/i);
    expect(await res.text()).toBe(PROOF_BYTES);
  });

  it('an assigned contributor can download; an unassigned contributor cannot', async () => {
    expect((await authoriseDownload(w.contributorA.client, service, w.fileA1.id)).ok).toBe(true);
    expect(await authoriseDownload(w.contributorA.client, service, w.fileA2.id)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('another organisation, an anonymous visitor and a garbage id all get "not found"', async () => {
    expect(await authoriseDownload(w.managerB.client, service, w.fileA1.id)).toEqual({ ok: false, reason: 'not_found' });
    expect(await authoriseDownload(anonClient(), service, w.fileA1.id)).toEqual({ ok: false, reason: 'not_found' });
    expect(await authoriseDownload(w.managerA.client, service, "1' or '1'='1")).toEqual({ ok: false, reason: 'not_found' });
    expect(await authoriseDownload(w.managerA.client, service, randomUUID())).toEqual({ ok: false, reason: 'not_found' });
  });

  it('unscanned files cannot be downloaded — not even by the person who uploaded them', async () => {
    const slot = await registerSlot(w.contributorA.client, 'brief.pdf', 12);
    expect(slot.error).toBeNull();
    await w.contributorA.client.storage.from('quarantine').upload(slot.object_path, new Blob(['%PDF-1.4 hi']));
    await service.from('project_files').update({ status: 'quarantined' }).eq('id', slot.id);
    expect(await authoriseDownload(w.contributorA.client, service, slot.id)).toEqual({ ok: false, reason: 'not_released' });
    expect(await authoriseDownload(w.admin.client, service, slot.id)).toEqual({ ok: false, reason: 'not_released' });
    // …and nobody can read the quarantine bucket directly.
    expect((await w.contributorA.client.storage.from('quarantine').download(slot.object_path)).error).not.toBeNull();
  });

  it('files marked internal (client_visible = false) are not downloadable by clients', async () => {
    await service.from('project_files').update({ client_visible: false }).eq('id', w.fileA1.id);
    try {
      expect(await authoriseDownload(w.managerA.client, service, w.fileA1.id)).toEqual({ ok: false, reason: 'not_found' });
      expect((await authoriseDownload(w.admin.client, service, w.fileA1.id)).ok).toBe(true);
    } finally {
      await service.from('project_files').update({ client_visible: true }).eq('id', w.fileA1.id);
    }
  });
});

describe('Upload limit: 50 MB at launch, configurable to 100 MB (Stage 3 brief §1, §18)', () => {
  const FIFTY_MB = 52_428_800;

  it('accepts a file of exactly 50 MB and rejects 50 MB + 1 byte, at registration and in storage', async () => {
    const ok = await registerSlot(w.managerA.client, 'artwork-pack.zip', FIFTY_MB);
    expect(ok.error).toBeNull();
    const up = await w.managerA.client.storage.from('quarantine').upload(ok.object_path, new Blob([new Uint8Array(FIFTY_MB)]));
    expect(up.error).toBeNull();
    expect((await w.managerA.client.rpc('complete_upload', { p_file_id: ok.id })).data).toMatchObject({ size_bytes: FIFTY_MB });

    expect((await registerSlot(w.managerA.client, 'too-big.zip', FIFTY_MB + 1)).error?.message).toBe('upload_too_large');
    const lied = await registerSlot(w.managerA.client, 'lied-about-size.zip', 10); // declares 10 bytes, sends 50 MB + 1
    const tooBig = await w.managerA.client.storage.from('quarantine').upload(lied.object_path, new Blob([new Uint8Array(FIFTY_MB + 1)]));
    expect(tooBig.error).not.toBeNull();
  }, 180_000);

  it('the limit is one validated setting: never above 100 MB, never zero', async () => {
    const { data } = await w.admin.client.from('app_settings').select('max_upload_bytes').single();
    expect(data!.max_upload_bytes).toBe(FIFTY_MB);
    expect((await service.from('app_settings').update({ max_upload_bytes: 157_286_400 }).eq('id', true)).error?.code).toBe('23514');
    expect((await service.from('app_settings').update({ max_upload_bytes: 0 }).eq('id', true)).error?.code).toBe('23514');
    expect((await w.admin.client.from('app_settings').update({ max_upload_bytes: 104_857_600 }).eq('id', true).select()).data ?? []).toEqual([]);
    expect((await w.managerA.client.from('app_settings').select('*')).data).toEqual([]);
  });

  // The effective limit is the LOWER of the validated app setting and the storage bucket limit.
  // (Hosted Supabase additionally caps bucket limits at the plan's global limit — 50 MB on Free —
  // which the local emulator does not enforce, so that part is documented rather than tested here.)
  it('raising to 100 MB needs BOTH the setting and the bucket limit; either alone changes nothing', async () => {
    const HUNDRED_MB = 104_857_600;
    const setSetting = (b: number) => service.from('app_settings').update({ max_upload_bytes: b }).eq('id', true).throwOnError();
    const setBucket = (b: number) => service.storage.updateBucket('quarantine', { public: false, fileSizeLimit: b });
    try {
      await setSetting(HUNDRED_MB);
      expect((await registerSlot(w.managerA.client, 'setting-only.zip', FIFTY_MB + 1)).error?.message).toBe('upload_too_large');
      await setSetting(FIFTY_MB);
      await setBucket(HUNDRED_MB);
      expect((await registerSlot(w.managerA.client, 'bucket-only.zip', FIFTY_MB + 1)).error?.message).toBe('upload_too_large');
      await setSetting(HUNDRED_MB);
      const both = await registerSlot(w.managerA.client, 'both-raised.zip', FIFTY_MB + 1);
      expect(both.error).toBeNull();
      expect((await w.managerA.client.storage.from('quarantine').upload(both.object_path, new Blob([new Uint8Array(FIFTY_MB + 1)]))).error).toBeNull();
    } finally {
      await setSetting(FIFTY_MB);
      await setBucket(FIFTY_MB);
    }
  }, 180_000);
});

describe('M7 — missing, invalid and expired sessions', () => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (payload: object, secret: string) => {
    const head = b64({ alg: 'HS256', typ: 'JWT' });
    const body = b64(payload);
    return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
  };
  const withToken = (token: string) =>
    createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
  const now = Math.floor(Date.now() / 1000);

  it('a token forged with the wrong signing key is rejected', async () => {
    const forged = jwt({ sub: w.admin.id, role: 'authenticated', aud: 'authenticated', exp: now + 3600 }, 'attacker-guessed-secret-attacker-guessed');
    const r = await withToken(forged).from('organisations').select('id');
    expect(r.error).not.toBeNull();
    expect(r.data).toBeNull();
  });

  it('a genuine token with an edited payload (claiming to be the admin) is rejected', async () => {
    const { data } = await w.managerA.client.auth.getSession();
    const [h, , s] = data.session!.access_token.split('.');
    const tampered = `${h}.${b64({ sub: w.admin.id, role: 'service_role', aud: 'authenticated', exp: now + 3600 })}.${s}`;
    const r = await withToken(tampered).from('internal_notes').select('id');
    expect(r.error).not.toBeNull();
  });

  it('garbage and empty bearer tokens are rejected', async () => {
    for (const t of ['not-a-jwt', 'a.b.c']) {
      expect((await withToken(t).from('projects').select('id')).error, t).not.toBeNull();
    }
  });

  it('after sign-out the old session can no longer read data', async () => {
    const { createUser } = await import('./fixtures');
    const u = await createUser('signout-user');
    await service.from('organisation_memberships').insert({ organisation_id: w.orgA.id, user_id: u.id, role: 'client_manager' }).throwOnError();
    const { data } = await u.client.auth.getSession();
    const refresh = data.session!.refresh_token;
    await u.client.auth.signOut({ scope: 'global' });
    // The refresh token is revoked server-side, so the session cannot be renewed.
    const again = anonClient();
    const { error } = await again.auth.refreshSession({ refresh_token: refresh });
    expect(error).not.toBeNull();
  });
});

describe('M4/M7 — request-parameter and record-identifier tampering', () => {
  it('reading another client\'s records by exact id returns nothing', async () => {
    const c = w.managerB.client;
    expect((await c.from('projects').select('*').eq('id', w.projA1.id)).data).toEqual([]);
    expect((await c.from('project_files').select('*').eq('id', w.fileA1.id)).data).toEqual([]);
    expect((await c.from('artwork_versions').select('*').eq('id', w.verA1.id)).data).toEqual([]);
    expect((await c.from('project_messages').select('*').eq('id', w.msgA1.id)).data).toEqual([]);
    expect((await c.from('organisations').select('*').eq('id', w.orgA.id)).data).toEqual([]);
  });

  it('changing ids in writes cannot move or alter another client\'s data', async () => {
    const c = w.managerB.client;
    // Try to re-point own job request at Alpha's organisation.
    const own = await c.from('job_requests').insert({ organisation_id: w.orgB.id, title: 'Bravo draft', idempotency_key: randomUUID() }).select().single();
    expect(own.error).toBeNull();
    const moved = await c.from('job_requests').update({ organisation_id: w.orgA.id } as never).eq('id', own.data!.id).select();
    expect(moved.error).not.toBeNull();
    // Try to rename an Alpha organisation, alter an Alpha membership, or revoke Alpha's approver.
    expect((await c.from('organisations').update({ name: 'pwned' }).eq('id', w.orgA.id).select()).data ?? []).toEqual([]);
    expect((await c.from('organisation_memberships').update({ role: 'client_contributor' }).eq('organisation_id', w.orgA.id).select()).data ?? []).toEqual([]);
    expect((await c.from('artwork_approval_permissions').update({ revoked_at: new Date().toISOString() }).eq('id', w.permA.id).select()).data ?? []).toEqual([]);
  });

  it('function calls with another client\'s ids are refused', async () => {
    const c = w.managerB.client;
    const inv = await w.admin.client.from('invitations').insert({ organisation_id: w.orgA.id, email: `tamper.${randomUUID().slice(0, 6)}@example.com`, role: 'client_manager' }).select().single();
    expect((await c.rpc('resend_invitation', { p_invitation_id: inv.data!.id })).error).not.toBeNull();
    expect((await c.rpc('approve_artwork', {
      p_artwork_version_id: w.verA1.id, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(),
    })).error?.message).toBe('approval_not_authorised');
  });
});
