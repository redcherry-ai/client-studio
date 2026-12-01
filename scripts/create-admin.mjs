#!/usr/bin/env node
/**
 * Bootstrap (or promote) a Red Cherry system administrator.
 *
 *   node --env-file=.env.local scripts/create-admin.mjs --email you@redcherry.co.nz --name "Your Name"
 *
 * - Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in the environment.
 * - Creates the account (if needed) with a random temporary password that is
 *   NOT printed; the administrator then uses "Forgotten your password?" to set
 *   their own. Administrator status is only ever granted from the command line.
 * - --internal-approver also lets them give Red Cherry's internal artwork
 *   approval (Stage 3); --revoke-internal-approver removes only that right.
 *   This right, too, can only be set here — never through the app.
 */
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' }, revoke: { type: 'boolean' }, 'internal-approver': { type: 'boolean' }, 'revoke-internal-approver': { type: 'boolean' } } });
if (!values.email) {
  console.error('Usage: scripts/create-admin.mjs --email <address> [--name "Full Name"] [--internal-approver | --revoke-internal-approver] [--revoke]');
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set.');
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });
const email = values.email.trim().toLowerCase();

let { data: profile } = await supabase.from('profiles').select('id, is_admin').eq('email', email).maybeSingle();
if (!profile) {
  if (values.revoke) { console.error('No such user.'); process.exit(1); }
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: randomBytes(24).toString('base64url') + '9a',
    email_confirm: true,
    user_metadata: { full_name: values.name ?? null },
  });
  if (error) { console.error(error.message); process.exit(1); }
  profile = { id: data.user.id, is_admin: false };
  console.log(`Created account for ${email}. Use "Forgotten your password?" on the sign-in page to set a password.`);
}
const update = values.revoke
  ? { is_admin: false, can_approve_internally: false }
  : { is_admin: true, ...(values['internal-approver'] ? { can_approve_internally: true } : {}), ...(values['revoke-internal-approver'] ? { can_approve_internally: false } : {}) };
const { error } = await supabase.from('profiles').update(update).eq('id', profile.id);
if (error) { console.error(error.message); process.exit(1); }
console.log(values.revoke ? `${email} is no longer an administrator.` : `${email} is now a Red Cherry administrator.`);
if (!values.revoke && values['internal-approver']) console.log(`${email} can give Red Cherry internal artwork approvals.`);
if (!values.revoke && values['revoke-internal-approver']) console.log(`${email} can no longer give Red Cherry internal artwork approvals.`);
