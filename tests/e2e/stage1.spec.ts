import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, signIn } from './helpers';

/*
 * Stage 1 acceptance journeys, run against `next start` + local Supabase with
 * the demo seed (scripts/seed-demo.mjs). Fictional data only.
 */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';

test('signed-out visitors are sent to sign in; there is no public sign-up', async ({ page }) => {
  for (const path of ['/dashboard', '/admin', '/account', '/admin/organisations']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
  await expect(page.getByText('Access is by invitation only')).toBeVisible();
  await expect(page.getByRole('link', { name: /sign up|register|create account/i })).toHaveCount(0);
});

test('wrong password gives a generic error', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('mere@tui-coffee.test');
  await page.getByLabel('Password').fill('not-the-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('did not match an active account')).toBeVisible();
});

test('full invitation journey: admin creates client, invites, invitee activates account', async ({ page, browser }) => {
  const orgName = `Kererū Bakery ${run}`;
  const invitee = `aroha.${run}@kereru-bakery.test`;

  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/admin/);
  await page.goto('/admin/organisations');
  await page.getByLabel('Organisation name').fill(orgName);
  await page.getByRole('button', { name: 'Create organisation' }).click();
  await expect(page.getByRole('heading', { name: orgName })).toBeVisible();

  await page.getByLabel('Email address').fill(invitee);
  await page.getByLabel('Role', { exact: true }).selectOption('client_manager');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${invitee}`)).toBeVisible();

  // The email is delivered immediately by the outbox dispatcher.
  const body = await latestEmail(invitee, 'invited');
  expect(body).toContain(orgName);
  const link = body.match(/http:\/\/localhost:3000\/invite\/[A-Za-z0-9_-]{43}/)![0];

  const guest = await browser.newContext();
  const g = await guest.newPage();
  await g.goto(link);
  await expect(g.getByText(orgName)).toBeVisible();
  await expect(g.getByLabel('Email')).toHaveValue(invitee);
  await g.getByLabel('Your full name').fill('Aroha Ngata');
  await g.getByLabel('Create a password').fill('shortpass1');
  await g.getByLabel('Confirm password').fill('short');
  await g.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(g.getByText('Use at least 12 characters')).toBeVisible();

  await g.getByLabel('Create a password').fill('Pohutukawa-Summer-2026');
  await g.getByLabel('Confirm password').fill('Pohutukawa-Summer-2026');
  await g.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(g).toHaveURL(/\/dashboard\?welcome=1/);
  await expect(g.getByText('Your account is ready')).toBeVisible();
  await expect(g.getByText(`${orgName} · Client Manager`)).toBeVisible();

  // Link is single-use.
  await g.goto(link);
  await expect(g.getByText('already been accepted')).toBeVisible();

  // Client cannot reach administration (404, no disclosure).
  const resp = await g.goto('/admin');
  expect(resp?.status()).toBe(404);
  await guest.close();

  // Admin grants approval authority; a manager is not an approver until then.
  await page.reload();
  await expect(page.getByText('Aroha Ngata').first()).toBeVisible();
  await page.getByLabel('Member').selectOption({ label: 'Aroha Ngata (Client Manager)' });
  await page.getByRole('button', { name: 'Grant approval authority' }).click();
  await expect(page.getByText('Approval authority granted')).toBeVisible();
  await expect(page.getByText('Approver', { exact: true })).toBeVisible();

  // Audit trail records it.
  await page.goto('/admin/activity');
  await expect(page.getByText('artwork_approval_permissions.insert').first()).toBeVisible();
  await expect(page.getByText('invitation.accepted').first()).toBeVisible();
});

test('tenant isolation in the UI: each client sees only their own projects', async ({ browser }) => {
  const mere = await browser.newPage();
  await signIn(mere, 'mere@tui-coffee.test');
  await expect(mere.getByText('Takeaway cup sleeve').first()).toBeVisible();
  await expect(mere.getByText('Winter menu boards').first()).toBeVisible();
  await expect(mere.getByText('Clinic window signage')).toHaveCount(0);
  await expect(mere.getByText('Designated artwork approver')).toBeVisible();

  const sam = await browser.newPage();
  await signIn(sam, 'sam@tui-coffee.test');
  await expect(sam.getByText('Takeaway cup sleeve').first()).toBeVisible();
  await expect(sam.getByText('Winter menu boards')).toHaveCount(0); // contributor: assigned projects only
  await expect(sam.getByRole('link', { name: 'Submit new job request' })).toHaveCount(0); // managers only
  await expect(mere.getByRole('link', { name: 'Submit new job request' })).toBeVisible();

  const jo = await browser.newPage();
  await signIn(jo, 'jo@harbour-physio.test');
  await expect(jo.getByText('Clinic window signage').first()).toBeVisible();
  await expect(jo.getByText('Takeaway cup sleeve')).toHaveCount(0);
  await expect(jo.getByText('Tūī Coffee')).toHaveCount(0);
});

test('deactivating an account cuts off an active session immediately', async ({ page, browser }) => {
  const email = `leaver.${run}@tui-coffee.test`;
  // Create the leaver via the invitation flow.
  await signIn(page, ADMIN);
  await page.goto('/admin/organisations');
  await page.getByRole('link', { name: /Tūī Coffee Roasters/ }).click();
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Role', { exact: true }).selectOption('client_manager');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const link = (await latestEmail(email, 'invited')).match(/http:\/\/localhost:3000\/invite\/\S{43}/)![0];

  const ctx = await browser.newContext();
  const leaver = await ctx.newPage();
  await leaver.goto(link);
  await leaver.getByLabel('Your full name').fill('Lee Leaver');
  await leaver.getByLabel('Create a password').fill('Temporary-Pass-2026');
  await leaver.getByLabel('Confirm password').fill('Temporary-Pass-2026');
  await leaver.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(leaver.getByText('Takeaway cup sleeve').first()).toBeVisible();

  await page.reload();
  const row = page.getByRole('listitem').filter({ hasText: email });
  await row.getByRole('button', { name: 'Deactivate account' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: email }).getByText('Account deactivated')).toBeVisible();

  await leaver.goto('/dashboard');
  await expect(leaver).toHaveURL(/\/login/);
  await leaver.getByLabel('Email').fill(email);
  await leaver.getByLabel('Password').fill('Temporary-Pass-2026');
  await leaver.getByRole('button', { name: 'Sign in' }).click();
  await expect(leaver.getByText('did not match an active account')).toBeVisible();
  await ctx.close();
});

test('password reset by email', async ({ page }) => {
  // A throwaway local account so demo passwords are untouched.
  const email = `reset.${run}@harbour-physio.test`;
  const { createClient } = await import('@supabase/supabase-js');
  const env = Object.fromEntries((await import('node:fs')).readFileSync('.env.local', 'utf8').split('\n')
    .filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const svc = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  await svc.auth.admin.createUser({ email, password: 'Original-Pass-2026', email_confirm: true });

  await page.goto('/forgot-password');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText('If an account exists')).toBeVisible();
  const body = await latestEmail(email, 'Reset');
  const link = body.match(/http:\/\/127\.0\.0\.1:54321\/auth\/v1\/verify\S+/)![0];
  await page.goto(link);
  await expect(page).toHaveURL(/\/account\/update-password/);
  await page.getByLabel('New password', { exact: true }).fill('Brand-New-Pass-2026');
  await page.getByLabel('Confirm new password').fill('Brand-New-Pass-2026');
  await page.getByRole('button', { name: 'Update password' }).click();
  await expect(page.getByText('Your password has been updated')).toBeVisible();
  await signIn(page, email, 'Brand-New-Pass-2026');
});

test('optional two-step verification: enrol, then a code is required at sign-in', async ({ page }) => {
  const { totp } = await import('../totp');
  const email = `mfa.${run}@harbour-physio.test`;
  const { createClient } = await import('@supabase/supabase-js');
  const env = Object.fromEntries((await import('node:fs')).readFileSync('.env.local', 'utf8').split('\n')
    .filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const svc = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const { data } = await svc.auth.admin.createUser({ email, password: 'Mfa-Test-Pass-2026', email_confirm: true });
  const { data: org } = await svc.from('organisations').select('id').eq('slug', 'harbour-physio-demo').single();
  await svc.from('organisation_memberships').insert({ organisation_id: org!.id, user_id: data.user!.id, role: 'client_manager' });

  await signIn(page, email, 'Mfa-Test-Pass-2026');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Turn on two-step verification' }).click();
  await page.getByText("Can't scan? Enter this key manually").click();
  const secret = (await page.locator('details code').textContent())!.trim();
  await page.getByLabel('Code from your app').fill(totp(secret));
  await page.getByRole('button', { name: 'Confirm and turn on' }).click();
  await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible(); // factor listed as active

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Mfa-Test-Pass-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/login\/mfa/);
  // Skipping the code does not give access.
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\/mfa/);
  await page.getByLabel('Authentication code').fill('000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('That code was not accepted')).toBeVisible();
  await page.getByLabel('Authentication code').fill(totp(secret, Date.now() + 30_000));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText('Clinic window signage').first()).toBeVisible();
});

test('file downloads go through the server check: own files yes, other clients no, signed out no', async ({ browser, request }) => {
  const { createClient } = await import('@supabase/supabase-js');
  const env = Object.fromEntries((await import('node:fs')).readFileSync('.env.local', 'utf8').split('\n')
    .filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const svc = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const fileFor = async (filename: string) => {
    const { data } = await svc.from('project_files').select('id, object_path').eq('original_filename', filename).limit(1).single();
    await svc.storage.from('project-files').upload(data!.object_path, new Blob(['%PDF-1.4 demo']), { upsert: true });
    return data!.id as string;
  };
  const tui = await fileFor('Takeaway cup sleeve v1.pdf');
  const harbour = await fileFor('Clinic window signage v1.pdf');

  const mere = await browser.newPage();
  await signIn(mere, 'mere@tui-coffee.test');
  const own = await mere.request.get(`/api/files/${tui}/download`, { maxRedirects: 0 });
  expect(own.status()).toBe(303);
  const signed = own.headers()['location'];
  expect(signed).toContain('/storage/v1/object/sign/project-files/');
  const file = await mere.request.get(signed);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-disposition']).toMatch(/attachment/);

  const other = await mere.request.get(`/api/files/${harbour}/download`, { maxRedirects: 0 });
  expect(other.status()).toBe(404);

  const anon = await request.get(`/api/files/${tui}/download`, { maxRedirects: 0 });
  expect([307, 308]).toContain(anon.status()); // proxy sends signed-out visitors to /login
  expect(anon.headers()['location']).toContain('/login');
});

test('the email worker endpoint refuses callers without the dispatch secret', async ({ request }) => {
  expect((await request.post('/api/outbox/dispatch')).status()).toBe(401);
  expect((await request.post('/api/outbox/dispatch', { headers: { Authorization: 'Bearer wrong-secret-wrong-secret' } })).status()).toBe(401);
});
