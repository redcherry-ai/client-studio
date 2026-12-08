/**
 * Enhancement E4d — review reminders (decision F5). Database / API level,
 * with the clock passed in so any New Zealand day and hour can be tested.
 * Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildWorld, service, type World } from './fixtures';

type Client = SupabaseClient;
let w: World;

/** A New Zealand calendar date `days` from today, and an instant on that date at `hour` NZ time. */
function nzDate(days: number) {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Pacific/Auckland' }));
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function nzInstant(date: string, hour: number) {
  // Try both NZ offsets; pick the one that lands on the wanted local hour.
  for (const off of ['+13:00', '+12:00']) {
    const t = new Date(`${date}T${String(hour).padStart(2, '0')}:30:00${off}`);
    const local = new Date(t.toLocaleString('en-US', { timeZone: 'Pacific/Auckland' }));
    if (local.getHours() === hour) return t.toISOString();
  }
  throw new Error('no instant');
}
const run = async (date: string, hour = 10) =>
  (await service.rpc('run_review_reminders', { p_now: nzInstant(date, hour) }).throwOnError()).data as { sent: number; outside_hours: boolean };

async function proofFile() {
  const id = randomUUID();
  await service.from('project_files').insert({
    id, organisation_id: w.orgA.id, project_id: w.projA1.id, uploaded_by: w.admin.id, category: 'proof', bucket: 'project-files',
    object_path: `${w.orgA.id}/${id}/r.pdf`, original_filename: `rem-${id.slice(0, 4)}.pdf`, size_bytes: 2048, status: 'available', scan_status: 'clean', sha256: 'e'.repeat(64),
  }).throwOnError();
  return id;
}
/** A package with one published version, due on `due` (NZ date). */
async function proof(title: string, due: string, pkgId?: string) {
  const a = w.admin.client;
  const pkg = pkgId ?? ((await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: title, p_proof_type: 'artwork' })).data as { id: string }).id;
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg })).data as { id: string };
  await a.rpc('add_version_file', { p_version_id: v.id, p_file_id: await proofFile() }).throwOnError();
  await service.from('artwork_versions').update({ requested_review_date: due }).eq('id', v.id).throwOnError();
  await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
  return { pkg, version: v.id };
}
const reminders = async (version: string) =>
  (await service.from('proof_reminders').select('kind, step, outcome, recipients').eq('artwork_version_id', version).order('created_at').order('step')).data!;
const mail = async (version: string) =>
  (await service.from('notification_outbox').select('template, recipient_user_id, payload')
    .in('template', ['client_review_reminder', 'client_approval_reminder']).eq('payload->>proof_package_id',
      (await service.from('artwork_versions').select('proof_package_id').eq('id', version).single()).data!.proof_package_id)).data!;

beforeAll(async () => {
  w = await buildWorld();
  await service.from('profiles').update({ can_approve_internally: true }).eq('id', w.admin.id).throwOnError();
}, 60_000);

describe('who can control reminders', () => {
  it('clients cannot run the job, change schedules, pause, send by hand or read the history', async () => {
    const { pkg } = await proof('Perm test', nzDate(0));
    for (const u of [w.managerA, w.approverA, w.contributorA, w.managerB]) {
      expect((await u.client.rpc('run_review_reminders')).error).toBeTruthy();
      expect((await u.client.rpc('set_organisation_reminders', { p_organisation_id: w.orgA.id, p_enabled: false, p_steps: [0] })).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('set_proof_reminders', { p_package_id: pkg, p_paused: true })).error?.message).toBe('not_authorised');
      expect((await u.client.rpc('send_review_reminder_now', { p_package_id: pkg })).error?.message).toBe('not_authorised');
      expect((await u.client.from('proof_reminders').select('id')).data).toEqual([]);
      expect((await u.client.from('organisations').update({ reminders_enabled: false } as never).eq('id', w.orgA.id)).error).toBeTruthy();
    }
    expect((await w.admin.client.rpc('run_review_reminders')).error).toBeTruthy();   // the scheduled job only
  });

  it('steps are validated: one to three, each 0–30 days', async () => {
    const { pkg } = await proof('Steps test', nzDate(0));
    for (const bad of [[], [0, 1, 2, 3], [-1], [31]]) {
      expect((await w.admin.client.rpc('set_proof_reminders', { p_package_id: pkg, p_paused: false, p_steps: bad })).error?.message).toBe('invalid_reminder_steps');
    }
    await w.admin.client.rpc('set_proof_reminders', { p_package_id: pkg, p_paused: false, p_steps: [5, 1, 1] }).throwOnError();
    expect((await service.from('proof_packages').select('reminder_steps').eq('id', pkg).single()).data!.reminder_steps).toEqual([1, 5]);
  });
});

describe('scheduled reminders', () => {
  it('go out on the due date and then 3 and 7 days late, once each, only in NZ working hours, to the right people', async () => {
    const due = nzDate(-10);
    const { version } = await proof('Schedule test', due);
    expect((await run(due, 3)).outside_hours).toBe(true);          // 3 a.m.: nothing
    expect(await reminders(version)).toEqual([]);

    expect((await run(nzDate(-11))).sent).toBe(0);                 // before the date: nothing
    await run(due);                                                // day 0
    await run(due);                                                // repeat: no duplicate
    await run(nzDate(-8));                                         // day 2: nothing new
    await run(nzDate(-7));                                         // day 3
    await run(nzDate(-3));                                         // day 7
    await run(nzDate(0));                                          // day 10: no more steps
    const rows = await reminders(version);
    expect(rows.map((r) => [r.step, r.outcome])).toEqual([[0, 'sent'], [3, 'sent'], [7, 'sent']]);

    const sent = await mail(version);
    expect(sent.length).toBe(3 * rows[0].recipients);
    // F5: designated approvers get the approval reminder; others the review reminder. Never Red Cherry or the other organisation.
    const by = (u: string) => new Set(sent.filter((m) => m.recipient_user_id === u).map((m) => m.template));
    expect(by(w.approverA.id)).toEqual(new Set(['client_approval_reminder']));
    expect(by(w.managerA.id)).toEqual(new Set(['client_review_reminder']));
    expect(by(w.contributorA.id)).toEqual(new Set(['client_review_reminder']));
    expect(sent.some((m) => [w.admin.id, w.managerB.id, w.approverB.id].includes(m.recipient_user_id))).toBe(false);
  });

  it('a review date already well past sends only the latest step and records the missed ones', async () => {
    const { version } = await proof('Late date', nzDate(-4));
    await run(nzDate(0));
    expect((await reminders(version)).map((r) => [r.step, r.outcome])).toEqual([[0, 'skipped_later_step'], [3, 'sent']]);
  });

  it('chosen reviewers only; deactivated people are skipped', async () => {
    const { pkg, version } = await proof('Chosen reviewers', nzDate(0));
    await service.from('proof_package_reviewers').insert([
      { proof_package_id: pkg, organisation_id: w.orgA.id, user_id: w.contributorA.id },
      { proof_package_id: pkg, organisation_id: w.orgA.id, user_id: w.managerA.id },
    ]).throwOnError();
    await service.from('organisation_memberships').update({ status: 'deactivated' }).eq('organisation_id', w.orgA.id).eq('user_id', w.managerA.id).throwOnError();
    try {
      await run(nzDate(0));
      expect((await mail(version)).map((m) => m.recipient_user_id)).toEqual([w.contributorA.id]);
    } finally {
      await service.from('organisation_memberships').update({ status: 'active' }).eq('organisation_id', w.orgA.id).eq('user_id', w.managerA.id).throwOnError();
    }
  });

  it('stop on approval, changes requested or a newer version; skip paused proofs and projects on hold', async () => {
    const approved = await proof('Approved', nzDate(0));
    await (w.approverA.client as Client).rpc('approve_artwork', {
      p_artwork_version_id: approved.version, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(),
    }).throwOnError();

    const replaced = await proof('Replaced', nzDate(-1));
    await proof('Replaced', nzDate(5), replaced.pkg);              // v2 supersedes v1 (due in 5 days)

    const paused = await proof('Paused', nzDate(0));
    await w.admin.client.rpc('set_proof_reminders', { p_package_id: paused.pkg, p_paused: true }).throwOnError();

    await run(nzDate(0));
    expect(await reminders(approved.version)).toEqual([]);
    expect(await reminders(replaced.version)).toEqual([]);
    expect(await reminders(paused.version)).toEqual([]);

    // Project on hold.
    const held = await proof('On hold', nzDate(0));
    await service.from('projects').update({ status: 'on_hold' }).eq('id', w.projA1.id).throwOnError();
    try {
      await run(nzDate(0));
      expect(await reminders(held.version)).toEqual([]);
      expect((await w.admin.client.rpc('send_review_reminder_now', { p_package_id: held.pkg })).error?.message).toBe('project_paused');
    } finally {
      await service.from('projects').update({ status: 'in_progress' }).eq('id', w.projA1.id).throwOnError();
    }
  });

  it('a Red Cherry internal approval does not stop the client reminders', async () => {
    await service.from('projects').update({ client_signoff_required: true }).eq('id', w.projA1.id).throwOnError();
    const p = await proof('Internal first', nzDate(0));
    await w.admin.client.rpc('approve_internally', {
      p_artwork_version_id: p.version, p_declaration_version: 'internal-v1', p_confirmed: true, p_idempotency_key: randomUUID(),
    }).throwOnError();
    await run(nzDate(0));
    expect((await reminders(p.version)).map((r) => r.outcome)).toEqual(['sent']);
  });

  it('organisation reminders can be switched off', async () => {
    const p = await proof('Org off', nzDate(0));
    await w.admin.client.rpc('set_organisation_reminders', { p_organisation_id: w.orgA.id, p_enabled: false, p_steps: [0, 3, 7] }).throwOnError();
    try {
      await run(nzDate(0));
      expect(await reminders(p.version)).toEqual([]);
    } finally {
      await w.admin.client.rpc('set_organisation_reminders', { p_organisation_id: w.orgA.id, p_enabled: true, p_steps: [0, 3, 7] }).throwOnError();
    }
  });
});

describe('manual reminders', () => {
  it('Red Cherry can send one now (even while paused), not twice within an hour, and never for an approved proof', async () => {
    const p = await proof('Manual', nzDate(3));
    await w.admin.client.rpc('set_proof_reminders', { p_package_id: p.pkg, p_paused: true }).throwOnError();
    const n = (await w.admin.client.rpc('send_review_reminder_now', { p_package_id: p.pkg }).throwOnError()).data as number;
    expect(n).toBeGreaterThan(0);
    expect((await w.admin.client.rpc('send_review_reminder_now', { p_package_id: p.pkg })).error?.message).toBe('reminder_recently_sent');
    expect((await reminders(p.version)).map((r) => [r.kind, r.outcome])).toEqual([['manual', 'sent']]);

    const done = await proof('Manual approved', nzDate(0));
    await (w.approverA.client as Client).rpc('approve_artwork', {
      p_artwork_version_id: done.version, p_declaration_version: 'client-v2', p_confirmed: true, p_idempotency_key: randomUUID(),
    }).throwOnError();
    expect((await w.admin.client.rpc('send_review_reminder_now', { p_package_id: done.pkg })).error?.message).toBe('not_awaiting_review');
  });

  it('the reminder history cannot be edited or deleted, even by the service role', async () => {
    const row = (await service.from('proof_reminders').select('id').limit(1).single()).data!;
    expect((await service.from('proof_reminders').update({ outcome: 'skipped_later_step' }).eq('id', row.id)).error).toBeTruthy();
    expect((await service.from('proof_reminders').delete().eq('id', row.id)).error).toBeTruthy();
  });
});
