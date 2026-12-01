import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Stage 3 — Milestone 2: Red Cherry publishes artwork proofs and website
   previews; clients are told and see only published versions. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Café menus ${run}`;

test.describe.serial('publishing proofs', () => {
  let projectUrl = '';
  let proofUrl = '';

  test('admin creates an artwork proof; the draft stays hidden from the client', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/admin\/projects\/[0-9a-f-]+\?created=1/);
    projectUrl = page.url().split('?')[0];

    const form = page.getByTestId('new-proof-form');
    await form.getByLabel('Title').fill('Menu board');
    await form.getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    proofUrl = page.url();
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByLabel('Notes for the client').fill('Prices updated for summer.');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`menu-board-${run}.pdf`, '%PDF-1.4 menu board v1'));
    await expect(page.getByTestId('draft-file').getByText('Security check in progress')).toBeVisible({ timeout: 15_000 });

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', ''));
    await expect(client.getByText('Nothing to review yet')).toBeVisible();
    expect(await client.content()).not.toContain(`menu-board-${run}.pdf`);
  });

  test('publishing waits for the security check, then emails the client, who can view and download version 1', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(proofUrl);
    await expect(page.getByText('Waiting for the security check')).toBeVisible();
    scanNow();
    await page.reload();
    await expect(page.getByTestId('draft-file').getByText('Security check passed')).toBeVisible();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published. The client has been emailed.')).toBeVisible();
    await expect(page.getByTestId('version')).toHaveCount(1);

    const mail = await latestEmail(MANAGER, `Your Red Cherry artwork is ready for review — Menu board (${TITLE})`);
    expect(mail).toMatch(/\/projects\/[0-9a-f-]+\/proofs\/[0-9a-f-]+/);
    expect(mail).not.toContain(`menu-board-${run}.pdf`);

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', '') + '#proofs');
    const row = client.getByTestId('proof-package').filter({ hasText: 'Menu board' });
    await expect(row.getByText('Version 1')).toBeVisible();
    await expect(row.getByText('Awaiting client review')).toBeVisible();
    await row.getByRole('link').click();
    const proof = client.locator('#current');
    await expect(proof.getByText('Prices updated for summer.')).toBeVisible();
    const href = await proof.getByRole('link', { name: 'Download' }).getAttribute('href');
    expect((await client.request.get(href!, { maxRedirects: 0 })).status()).toBe(303);

    const other = await browser.newPage();
    await signIn(other, OTHER_ORG);
    expect((await other.request.get(href!, { maxRedirects: 0 })).status()).toBe(404);
  });

  test('a revision becomes version 2; version 1 stays in the history as superseded', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto(proofUrl);
    await page.getByRole('button', { name: 'Start version 2' }).click();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`menu-board-v2-${run}.pdf`, '%PDF-1.4 menu board v2'));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 2 for client review' }).click();
    await expect(page.getByText('Version 2 published.')).toBeVisible();
    await expect(page.getByTestId('version').first()).toContainText('Current');
    await expect(page.getByTestId('version').nth(1)).toContainText('Superseded');
    expect(await latestEmail(MANAGER, `Your revised artwork is ready — Menu board v2 (${TITLE})`)).toContain('version 2');
  });

  test('website preview: preview links must be on the staging site; the client gets the preview link', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await page.getByText('New artwork proof or website preview').click();
    const form = page.getByTestId('new-proof-form');
    await form.getByLabel('What are you sending for review?').selectOption('website_preview');
    await form.getByLabel('Title').fill('New website');
    await form.getByLabel('Staging site').fill('https://tui-staging.example.co.nz');
    await form.getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    await expect(page.getByText('Contact forms tested')).toBeVisible(); // launch checklist seeded

    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByLabel('Preview URL').fill('https://elsewhere.example.com/');
    await page.getByLabel('Deployment / release reference').fill(`dpl_${run}`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('must be on the staging site')).toBeVisible();
    await page.getByLabel('Preview URL').fill('https://tui-staging.example.co.nz/');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    await page.getByLabel('Page name').fill('Menu');
    await page.getByLabel('Path').fill('/menu');
    await page.getByRole('button', { name: 'Add page' }).click();
    await expect(page.getByTestId('website-page')).toContainText('/menu');
    await page.getByLabel('Password').fill('preview-only-pass');
    await page.getByRole('button', { name: 'Save staging login' }).click();
    await expect(page.getByText('Staging login saved (encrypted)')).toBeVisible();

    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();
    await expect(page.getByTestId('version')).toContainText(`Deployment dpl_${run}`);
    const mail = await latestEmail(MANAGER, `Your Red Cherry website preview is ready for review — New website (${TITLE})`);
    expect(mail).not.toContain('preview-only-pass');
    expect(mail).not.toContain('tui-staging');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(projectUrl.replace('/admin', ''));
    await client.getByTestId('proof-package').filter({ hasText: 'New website' }).getByRole('link').click();
    const link = client.getByRole('link', { name: 'Open the website preview ↗' });
    await expect(link).toHaveAttribute('href', 'https://tui-staging.example.co.nz/');
    await expect(link).toHaveAttribute('rel', /noopener/);
    expect(await client.content()).not.toContain('preview-only-pass');
  });
});
