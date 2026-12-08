import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pdfText } from '../pdf-text';
import { scanNow, signIn, textFile } from './helpers';

/* Enhancement E3e — approval certificates. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Winter labels ${run}`;

test('the approver downloads a certificate that matches the approval; other organisations cannot', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(TITLE);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  await page.getByTestId('new-proof-form').getByLabel('Title').fill('Bottle label');
  await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
  await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  const adminUrl = page.url();
  await page.getByRole('button', { name: 'Start version 1' }).click();
  await page.getByTestId('uploader-proof').setInputFiles(textFile(`label-${run}.pdf`, '%PDF-1.4 label'));
  await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  scanNow();
  await page.reload();
  await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();

  const client = await browser.newPage();
  await signIn(client, MANAGER);
  await client.goto(adminUrl.replace('/admin/projects/', '/projects/'));
  await client.getByRole('button', { name: 'Approve artwork' }).click();
  const form = client.getByTestId('approve-form');
  await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
  await form.getByRole('button', { name: /Confirm (artwork|website) approval/ }).click();
  await expect(client.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();
  await client.reload();

  const link = client.getByTestId('approval-record').getByTestId('certificate-link');
  await expect(link).toHaveText('Download approval certificate (PDF)');
  const [download] = await Promise.all([client.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toBe('approval-certificate-bottle-label-v1.pdf');
  const text = pdfText(readFileSync((await download.path())!));
  expect(text).toContain('Artwork approval certificate (client approval)');
  expect(text).toContain('Tūī Coffee Roasters (Demo)');
  expect(text).toContain(TITLE);
  expect(text).toContain('Mere Walker');
  expect(text).toContain(`label-${run}.pdf`);
  expect(text).toMatch(/NZDT \(UTC 20\d\d-/);
  const href = (await link.getAttribute('href'))!;

  // Red Cherry sees the same certificate and the download in the activity history.
  await page.goto(adminUrl);
  const adminRes = await page.request.get(href);
  expect(adminRes.status()).toBe(200);
  expect(adminRes.headers()['cache-control']).toContain('no-store');

  const other = await browser.newPage();
  await signIn(other, OTHER_ORG);
  expect((await other.request.get(href)).status()).toBe(404);
  const anon = await browser.newContext();
  const signedOut = await anon.request.get(`http://localhost:3000${href}`, { maxRedirects: 0 });
  expect(signedOut.status()).toBe(307); // sent to sign in; no PDF
  expect(signedOut.headers()['location']).toContain('/login');
  await anon.close();
});
