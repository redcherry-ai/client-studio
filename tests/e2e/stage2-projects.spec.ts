import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Stage 2 — Milestones 3–5: project dashboards, project page, files & visibility,
   discussion, activity, internal notes, "Waiting on" marker. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const CONTRIBUTOR = 'sam@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Café signage ${run}`;

async function adminUpload(page: Page, type: string, share: boolean, file: string) {
  await page.getByLabel('Type').selectOption(type);
  const box = page.getByLabel('Share with the client once the security check passes');
  if (type !== 'working_file') await box.setChecked(share);
  await page.getByTestId(`uploader-${type}`).setInputFiles(file);
  await expect(page.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
}

test.describe.serial('projects', () => {
  let projectUrl = '';

  test('admin creates a project directly; the client is told and can find it; other clients cannot', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByLabel('Description').fill('Window and counter signage for the new café.');
    await page.getByLabel('Category').selectOption({ label: 'Print Design' });
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/admin\/projects\/[0-9a-f-]+\?created=1/);
    projectUrl = page.url().split('?')[0];
    expect(await latestEmail(MANAGER, `New project: ${TITLE}`)).toContain('/projects/');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto('/projects?q=' + encodeURIComponent('signage ' + run));
    await expect(client.getByRole('link', { name: new RegExp(TITLE) })).toBeVisible();

    const other = await browser.newPage();
    await signIn(other, OTHER_ORG);
    await other.goto('/projects?q=' + run);
    await expect(other.getByText('No projects found')).toBeVisible();
    expect((await other.goto(projectUrl.replace('/admin', '')))!.status()).toBe(404);
  });

  test('Stage 3 statuses are not offered; status + dates changes show in the client history', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    const options = await page.getByLabel('Status').locator('option').allTextContents();
    expect(options).not.toContain('Approved');
    expect(options).not.toContain('Awaiting Client Review');
    await page.getByLabel('Status').selectOption('in_progress');
    await page.getByLabel('Agreed completion date').fill('2026-12-20');
    await page.getByRole('button', { name: 'Save project' }).click();
    await expect(page.getByText('Project saved.')).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', ''));
    await expect(client.getByText('Status changed to In Progress')).toBeVisible();
    await expect(client.getByText('20 Dec 2026')).toBeVisible();
  });

  test('files: shared documents reach the client; internal and working files never do', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await adminUpload(page, 'client_document', true, textFile(`menu-copy-${run}.pdf`, '%PDF-1.4 menu copy'));
    await adminUpload(page, 'client_document', false, textFile(`pricing-draft-${run}.pdf`, '%PDF-1.4 internal pricing'));
    await adminUpload(page, 'working_file', false, textFile(`master-${run}.psd`, '8BPS working file'));
    scanNow();
    await page.reload();
    const working = page.getByTestId('project-file').filter({ hasText: `master-${run}.psd` });
    await expect(working.getByText('Internal only')).toBeVisible();
    await expect(working.getByRole('button', { name: 'Share with client' })).toHaveCount(0);
    expect(await latestEmail(MANAGER, `New file available: ${TITLE}`)).toContain(`menu-copy-${run}.pdf`);

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', ''));
    const files = client.getByTestId('project-file');
    await expect(files.filter({ hasText: `menu-copy-${run}.pdf` })).toBeVisible();
    await expect(files.filter({ hasText: `pricing-draft-${run}.pdf` })).toHaveCount(0);
    await expect(files.filter({ hasText: `master-${run}.psd` })).toHaveCount(0);
    // Not even mentioned in the client's activity history.
    expect(await client.content()).not.toContain(`master-${run}.psd`);
    expect(await client.content()).not.toContain(`pricing-draft-${run}.pdf`);
    const dl = await client.request.get(await client.getByTestId('project-file').filter({ hasText: `menu-copy-${run}.pdf` }).getByRole('link', { name: 'Download' }).getAttribute('href') as string, { maxRedirects: 0 });
    expect(dl.status()).toBe(303);
    await client.goto('/dashboard');
    await expect(client.getByRole('link', { name: `menu-copy-${run}.pdf`, exact: true })).toBeVisible();

    // Sharing the internal document makes it appear for the client.
    await page.getByTestId('project-file').filter({ hasText: `pricing-draft-${run}.pdf` }).getByRole('button', { name: 'Share with client' }).click();
    await expect(page.getByTestId('project-file').filter({ hasText: `pricing-draft-${run}.pdf` }).getByText('Shared')).toBeVisible();
    await client.goto(projectUrl.replace('/admin', ''));
    await expect(client.getByTestId('project-file').filter({ hasText: `pricing-draft-${run}.pdf` })).toBeVisible();
  });

  test('client upload and message: admins are emailed and the project shows "Waiting on: Red Cherry"', async ({ page, browser }) => {
    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', ''));
    await client.getByTestId('uploader-source').setInputFiles(textFile(`our-logo-${run}.ai`, '%!PS-Adobe logo'));
    await expect(client.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
    scanNow();
    expect(await latestEmail(ADMIN, `Client upload: our-logo-${run}.ai`)).toContain(TITLE);

    await client.reload();
    await client.getByLabel('New message').fill('Could the window sign be bilingual (English and te reo Māori)?');
    await client.getByText('Attach files').click();
    await client.getByTestId('uploader-message_attachment').setInputFiles(textFile(`wording-${run}.docx`, 'PK wording'));
    await expect(client.getByText('(1 ready)')).toBeVisible({ timeout: 15_000 });
    await client.getByRole('button', { name: 'Send message' }).click();
    await expect(client.getByTestId('message').filter({ hasText: 'bilingual' })).toBeVisible();
    expect(await latestEmail(ADMIN, `New message: ${TITLE}`)).toContain('new message');

    await signIn(page, ADMIN);
    await page.goto('/admin/projects?q=' + run);
    const row = page.getByTestId('project-row').filter({ hasText: TITLE });
    await expect(row.getByText('Waiting on: Red Cherry')).toBeVisible();
    await expect(row.getByText('Reply to client message')).toBeVisible();

    await page.goto(projectUrl);
    scanNow();
    await page.reload();
    await expect(page.getByTestId('message').filter({ hasText: 'bilingual' }).getByRole('link', { name: `wording-${run}.docx` })).toBeVisible();
    await page.getByLabel('New message').fill('Yes — we will show both languages.');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByTestId('message').filter({ hasText: 'both languages' })).toBeVisible();
    await client.reload();
    await expect(client.getByTestId('message').filter({ hasText: 'both languages' })).toBeVisible();
  });

  test('internal notes stay inside Red Cherry', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await page.getByPlaceholder('Only Red Cherry can see this.').fill(`Secret margin note ${run}`);
    await page.getByRole('button', { name: 'Add internal note' }).click();
    await expect(page.getByText(`Secret margin note ${run}`).first()).toBeVisible();
    const client = await browser.newPage();
    await signIn(client, MANAGER);
    const res = await client.goto(projectUrl.replace('/admin', ''));
    expect(await res!.text()).not.toContain(`Secret margin note ${run}`);
  });

  test('contributors see a project only once assigned; archive moves it to the archived list', async ({ page, browser }) => {
    const sam = await browser.newPage();
    await signIn(sam, CONTRIBUTOR);
    expect((await sam.goto(projectUrl.replace('/admin', '')))!.status()).toBe(404);

    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await page.getByLabel('Add contributor').selectOption({ label: 'Sam Patel' });
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Sam Patel')).toBeVisible();
    expect((await sam.goto(projectUrl.replace('/admin', '')))!.status()).toBe(200);
    await expect(sam.getByRole('heading', { name: TITLE })).toBeVisible();

    await page.getByRole('button', { name: 'Archive project' }).click();
    await expect(page.getByRole('button', { name: 'Reopen project' })).toBeVisible();
    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto('/projects?status=archived');
    await expect(client.getByText(TITLE)).toBeVisible();
    await page.getByRole('button', { name: 'Reopen project' }).click();
    await expect(page.getByRole('button', { name: 'Archive project' })).toBeVisible();
  });
});
