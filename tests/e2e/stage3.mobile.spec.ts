import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { scanNow, signIn, textFile } from './helpers';

/* Stage 3 — phone-size usability: key client pages fit the screen and a proof
   can be reviewed and approved on a phone. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `page ${page.url()} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
}

test('a client reviews and approves a proof on a phone; pages fit the screen', async ({ page, browser }) => {
  // Set-up as Red Cherry on a desktop-sized page.
  const desk = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(desk, ADMIN);
  await desk.goto('/admin/projects/new');
  await desk.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await desk.getByLabel('Project title').fill(`Phone check ${run}`);
  await desk.getByRole('button', { name: 'Create project' }).click();
  await expect(desk).toHaveURL(/\?created=1/);
  await desk.getByTestId('new-proof-form').getByLabel('Title').fill('Flyer');
  await desk.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
  await expect(desk).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  const reviewUrl = desk.url().replace('/admin/projects/', '/projects/');
  await desk.getByRole('button', { name: 'Start version 1' }).click();
  await desk.getByTestId('uploader-proof').setInputFiles(textFile(`flyer-${run}.pdf`, '%PDF-1.4 flyer'));
  await expect(desk.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  scanNow();
  await desk.reload();
  await desk.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(desk.getByText('Version 1 published.')).toBeVisible();

  await signIn(page, MANAGER);
  for (const path of ['/dashboard', '/projects', reviewUrl.replace(/\/proofs\/.*/, ''), reviewUrl]) {
    await page.goto(path);
    await noSidewaysScroll(page);
  }
  await page.getByRole('button', { name: 'Approve artwork' }).click();
  const form = page.getByTestId('approve-form');
  await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
  await form.getByRole('button', { name: 'Confirm artwork approval' }).click();
  await expect(page.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();
  await noSidewaysScroll(page);
});
