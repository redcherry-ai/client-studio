import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Stage 3 — Milestone 4: Red Cherry works through client feedback and
   publishes the revision. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const TITLE = `Loyalty card ${run}`;

test.describe.serial('managing feedback', () => {
  let proofUrl = '';
  let reviewUrl = '';

  test('setup: proof published and the client requests changes', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await page.getByTestId('new-proof-form').getByLabel('Title').fill('Card');
    await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    proofUrl = page.url();
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`card-${run}.pdf`, '%PDF-1.4 card'));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();
    reviewUrl = /https?:\/\/\S+\/projects\/[0-9a-f-]+\/proofs\/[0-9a-f-]+/.exec(await latestEmail(MANAGER, `Your Red Cherry artwork is ready for review — Card (${TITLE})`))![0];

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewUrl);
    await client.getByLabel('Your feedback').fill(`Stamp boxes should be round (${run}).`);
    await client.getByRole('button', { name: 'Send change request on version 1' }).click();
    await expect(client.getByText('your change request has been sent')).toBeVisible();
  });

  test('the feedback area lists it first; Red Cherry works through it and the client sees progress', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/feedback');
    const row = page.getByTestId('feedback-row').filter({ hasText: TITLE });
    await expect(row).toContainText('Change request');
    await expect(row).toContainText('Submitted');
    await page.getByLabel('Kind').selectOption('comment');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByTestId('feedback-row').filter({ hasText: TITLE })).toHaveCount(0);
    await page.goto('/admin/feedback?type=website_preview');
    await expect(page.getByTestId('feedback-row').filter({ hasText: TITLE })).toHaveCount(0);
    await page.goto('/admin/feedback');
    await page.getByTestId('feedback-row').filter({ hasText: TITLE }).click();
    await expect(page).toHaveURL(/#fb-/);

    const fb = page.locator('#feedback').getByTestId('feedback').first();
    await expect(page.locator('#brief')).toBeVisible();
    await fb.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(fb).toContainText('Acknowledged');
    await fb.getByRole('button', { name: 'Mark in progress' }).click();
    await expect(fb).toContainText('In progress');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewUrl);
    await expect(client.getByTestId('feedback').first()).toContainText('In progress');
    await client.goto(reviewUrl.replace(/\/proofs\/.*/, ''));
    await expect(client.getByText('Feedback on “Card” marked in progress')).toBeVisible();
  });

  test('resolving without a new version returns the proof to the client; publishing a revision supersedes it', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(proofUrl);
    const fb = page.locator('#feedback').getByTestId('feedback').first();
    await fb.getByRole('button', { name: 'Mark resolved' }).click();
    await expect(fb).toContainText('Resolved');
    await expect(page.getByText('Awaiting client review').first()).toBeVisible();
    await fb.getByRole('button', { name: 'Reopen' }).click();
    await expect(page.getByText('Changes requested').first()).toBeVisible();

    await page.getByRole('button', { name: 'Start version 2' }).click();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`card-v2-${run}.pdf`, '%PDF-1.4 card v2'));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 2 for client review' }).click();
    await expect(page.getByText('Version 2 published.')).toBeVisible();
    await expect(page.locator('#feedback').getByTestId('feedback').first()).toContainText('Superseded by a newer version');
    await expect(page.locator('#feedback').getByRole('button', { name: /Resolve|Reopen|Acknowledge/ })).toHaveCount(0);

    await page.goto('/admin/feedback');
    await expect(page.getByTestId('feedback-row').filter({ hasText: TITLE })).toHaveCount(0);
    await page.goto('/admin/feedback?status=all');
    await expect(page.getByTestId('feedback-row').filter({ hasText: TITLE })).toContainText('Superseded');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewUrl);
    await expect(client.getByRole('button', { name: 'Send change request on version 2' })).toBeVisible();
    await expect(client.locator('#versions').getByTestId('version')).toHaveCount(2);
  });
});
