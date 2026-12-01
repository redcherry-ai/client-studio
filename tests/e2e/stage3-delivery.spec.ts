import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Stage 3 — Milestone 6: dashboards show proof work; after approval Red Cherry
   sends the final files as one delivery. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Menu reprint ${run}`;

test.describe.serial('dashboards and final files', () => {
  let proofUrl = '';
  let reviewUrl = '';

  test('a published proof appears on the client dashboard and in Red Cherry’s proofs list', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await page.getByTestId('new-proof-form').getByLabel('Title').fill('Counter menu');
    await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    proofUrl = page.url();
    reviewUrl = proofUrl.replace('/admin/projects/', '/projects/');
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`counter-menu-${run}.pdf`, '%PDF-1.4 menu'));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();

    await page.goto('/admin/proofs?status=awaiting_client_review');
    await expect(page.getByTestId('proof-row').filter({ hasText: TITLE })).toContainText('Waiting on the client');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto('/dashboard');
    const row = client.getByTestId('proof-to-review').filter({ hasText: TITLE });
    await expect(row).toContainText('Review & approve');
    await row.click();
    await expect(client).toHaveURL(reviewUrl);
    await client.getByRole('button', { name: 'Approve artwork' }).click();
    const form = client.getByTestId('approve-form');
    await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
    await form.getByRole('button', { name: /Confirm (artwork|website) approval/ }).click();
    await expect(client.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();
    await client.goto('/dashboard');
    await expect(client.getByTestId('proof-to-review').filter({ hasText: TITLE })).toHaveCount(0);
  });

  test('Red Cherry uploads the final files and sends them together; the client gets one email and downloads them', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/proofs?status=approved&type=artwork');
    await expect(page.getByTestId('proof-row').filter({ hasText: TITLE })).toContainText('Send the final files');
    await page.goto(proofUrl);
    await page.waitForLoadState('networkidle'); // uploader must be interactive before files are picked
    await page.getByTestId('uploader-final').setInputFiles([textFile(`counter-menu-print-${run}.pdf`, '%PDF-1.4 print'), textFile(`counter-menu-screen-${run}.pdf`, '%PDF-1.4 screen')]);
    const form = page.getByTestId('final-files-form');
    await expect(form.getByRole('checkbox')).toHaveCount(2, { timeout: 20_000 }); // listed as soon as uploaded
    await expect(form.getByText('Security check in progress')).toHaveCount(2);
    scanNow();
    await page.reload();
    await expect(form.getByText('Security check passed')).toHaveCount(2);
    await form.getByLabel('Note for the client (optional)').fill('Print-ready PDF for the printer and a screen version.');
    await form.getByRole('button', { name: 'Send final files to the client' }).click();
    await expect(page.getByText('Final files sent. The client team has been emailed.')).toBeVisible();
    await expect(page.getByTestId('final-batch')).toHaveCount(1);

    const mail = await latestEmail(MANAGER, `Final files ready: Counter menu — ${TITLE}`);
    expect(mail).toContain('2 final files');
    expect(mail).not.toContain(`counter-menu-print-${run}.pdf`);

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewUrl);
    const batch = client.locator('#final-files').getByTestId('final-batch');
    await expect(batch).toContainText(`counter-menu-print-${run}.pdf`);
    await expect(batch).toContainText('Print-ready PDF for the printer');
    const href = await batch.getByRole('link', { name: 'Download' }).first().getAttribute('href');
    expect((await client.request.get(href!, { maxRedirects: 0 })).status()).toBe(303);

    const other = await browser.newPage();
    await signIn(other, OTHER_ORG);
    expect((await other.request.get(href!, { maxRedirects: 0 })).status()).toBe(404);
  });
});
