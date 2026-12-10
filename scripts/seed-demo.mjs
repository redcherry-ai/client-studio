#!/usr/bin/env node
/**
 * Creates two unrelated demonstration client organisations with fictional
 * people, projects and proofs so the UI and the tenant boundaries can be
 * explored.
 *
 *   node --env-file=.env.local scripts/seed-demo.mjs
 *
 * Local projects use the fixed demo password printed at the end. A hosted
 * STAGING project (never production) needs `--staging` and a DEMO_PASSWORD of
 * at least 16 characters, because a hosted project is reachable from the
 * internet and the fixed password is published in this repository:
 *
 *   DEMO_PASSWORD=... node scripts/seed-demo.mjs --staging
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(url ?? '');
const staging = process.argv.includes('--staging');
let PASSWORD = 'RedCherryDemo2026';
if (!isLocal) {
  if (!staging || !/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url ?? '')) {
    console.error('Refusing to seed demo data into a non-local Supabase project (a hosted staging project needs --staging).');
    process.exit(1);
  }
  if ((process.env.DEMO_PASSWORD ?? '').length < 16) {
    console.error('A hosted staging project needs DEMO_PASSWORD of at least 16 characters; the local demo password is public.');
    process.exit(1);
  }
  PASSWORD = process.env.DEMO_PASSWORD;
}
const db = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const must = async (p) => { const { data, error } = await p; if (error) throw error; return data; };

async function user(email, fullName, isAdmin = false) {
  const existing = await must(db.from('profiles').select('id').eq('email', email).maybeSingle());
  let id = existing?.id;
  if (!id) {
    const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: fullName } });
    if (error) throw error;
    id = data.user.id;
  }
  await must(db.from('profiles').update({ is_admin: isAdmin, full_name: fullName }).eq('id', id));
  return id;
}

async function org(name, slug) {
  const existing = await must(db.from('organisations').select('id').eq('slug', slug).maybeSingle());
  return existing?.id ?? (await must(db.from('organisations').insert({ name, slug }).select('id').single())).id;
}

const admin = await user('studio-admin@redcherry.test', 'Riley Cherry (Demo Admin)', true);
// Decision C: the demo administrator may also give Red Cherry internal approvals.
await db.from('profiles').update({ can_approve_internally: true }).eq('id', admin);

const tui = await org('Tūī Coffee Roasters (Demo)', 'tui-coffee-demo');
const harbour = await org('Harbour Physio (Demo)', 'harbour-physio-demo');

const people = [
  [tui, 'mere@tui-coffee.test', 'Mere Walker', 'client_manager', true],
  [tui, 'sam@tui-coffee.test', 'Sam Patel', 'client_contributor', false],
  [harbour, 'jo@harbour-physio.test', 'Jo Chen', 'client_manager', true],
];
const ids = {};
for (const [orgId, email, name, role, approver] of people) {
  const id = await user(email, name);
  ids[email] = id;
  await db.from('organisation_memberships').upsert({ organisation_id: orgId, user_id: id, role, status: 'active' }, { onConflict: 'organisation_id,user_id' });
  if (approver) {
    const { error } = await db.from('artwork_approval_permissions').insert({ organisation_id: orgId, user_id: id, granted_by: admin });
    if (error && error.code !== '23505') throw error;
  }
}

async function project(orgId, title, status, deadlineDays) {
  const existing = await must(db.from('projects').select('id').eq('organisation_id', orgId).eq('title', title).maybeSingle());
  if (existing) return existing.id;
  const deadline = new Date(Date.now() + deadlineDays * 86400000).toISOString().slice(0, 10);
  const p = await must(db.from('projects').insert({ organisation_id: orgId, title, status, agreed_completion_date: deadline, assigned_admin_id: admin, created_by: admin,
    description: 'Demonstration project', creative_brief: 'Demonstration brief.' }).select('id').single());
  const fileId = randomUUID();
  await must(db.from('project_files').insert({ id: fileId, organisation_id: orgId, project_id: p.id, uploaded_by: admin, category: 'proof',
    bucket: 'project-files', object_path: `${orgId}/${fileId}/${title.toLowerCase().replace(/\W+/g, '-')}-v1.pdf`,
    original_filename: `${title} v1.pdf`, mime_type: 'application/pdf', size_bytes: 482113, status: 'available', scan_status: 'clean' }));
  const pkg = await must(db.from('proof_packages').insert({ organisation_id: orgId, project_id: p.id, title: `${title} artwork`, created_by: admin }).select('id').single());
  const ver = await must(db.from('artwork_versions').insert({ organisation_id: orgId, project_id: p.id, proof_package_id: pkg.id, status: 'draft', created_by: admin }).select('id').single());
  await must(db.from('artwork_version_files').insert({ artwork_version_id: ver.id, organisation_id: orgId, file_id: fileId, added_by: admin }));
  await must(db.from('artwork_versions').update({ status: 'published', version_number: 1, review_status: 'awaiting_review', published_at: new Date().toISOString(), published_by: admin }).eq('id', ver.id));
  await must(db.from('proof_packages').update({ current_version_id: ver.id, status: 'awaiting_client_review' }).eq('id', pkg.id));
  await must(db.from('project_messages').insert({ organisation_id: orgId, project_id: p.id, author_id: admin, idempotency_key: randomUUID(),
    body: `Kia ora — the first proof for "${title}" is ready for your review.` }));
  return p.id;
}

const cups = await project(tui, 'Takeaway cup sleeve', 'awaiting_information', 10);
await project(tui, 'Winter menu boards', 'in_progress', 21);
await project(harbour, 'Clinic window signage', 'awaiting_final_approval', 7);
await db.from('project_memberships').upsert({ project_id: cups, organisation_id: tui, user_id: ids['sam@tui-coffee.test'] }, { onConflict: 'project_id,user_id' });

console.log(`Demo data ready. Password for all demo accounts: ${isLocal ? PASSWORD : '(the DEMO_PASSWORD you set)'}
  Admin:                       studio-admin@redcherry.test
  Tūī Coffee manager+approver: mere@tui-coffee.test
  Tūī Coffee contributor:      sam@tui-coffee.test (cup sleeve project only)
  Harbour Physio manager:      jo@harbour-physio.test`);
