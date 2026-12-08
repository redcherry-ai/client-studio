import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, pngFile, scanNow, signIn } from './helpers';

/* Enhancement E3b — design concept selection. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const PROJECT = `Cold brew label ${run}`;

test.describe.serial('concept selection', () => {
  let adminUrl = '';
  const clientUrl = () => adminUrl.replace('/admin/projects/', '/projects/');

  test('Red Cherry presents two concepts and publishes them', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(PROJECT);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await page.locator('details', { has: page.getByTestId('new-proof-form') }).evaluate((d: HTMLDetailsElement) => { d.open = true; });
    const form = page.getByTestId('new-proof-form');
    await form.getByLabel('What are you sending for review?').selectOption('concept_selection');
    await form.getByLabel('Title').fill('Label concepts');
    await form.getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    adminUrl = page.url();
    await expect(page.getByText('This is not final approval for production.')).toBeVisible();

    for (const [title, desc] of [['Minimalist', 'Clean type, lots of space'], ['Botanical', 'Hand-drawn coffee leaves']]) {
      const add = page.getByTestId('add-concept-form');
      await add.getByLabel('Title').fill(title);
      await add.getByLabel('Description').fill(desc);
      await add.getByRole('button', { name: 'Add concept' }).click();
      await expect(page.getByTestId('concept-editor').filter({ hasText: title })).toBeVisible();
    }
    await page.waitForLoadState('networkidle');
    await page.getByTestId('uploader-concept-A').setInputFiles(pngFile(`minimal-${run}.png`));
    await expect(page.getByTestId('concept-editor').nth(0).getByTestId('concept-file')).toHaveCount(1, { timeout: 15_000 });
    await page.getByTestId('uploader-concept-B').setInputFiles(pngFile(`botanical-${run}.png`));
    await expect(page.getByTestId('concept-editor').nth(1).getByTestId('concept-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByLabel('Clients may rank the concepts').check();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByTestId('concept-settings').getByText('Saved.')).toBeVisible();
    await page.getByRole('button', { name: 'Publish 2 concepts for the client' }).click();
    await expect(page.getByText('Concepts published. The client team has been emailed.')).toBeVisible();
    await expect(page.getByTestId('concept-card')).toHaveCount(2);
    expect(await latestEmail(MANAGER, `Design concepts ready for you — Label concepts (${PROJECT})`)).toContain('This is not final approval for production.');
  });

  test('the client compares, shares a preference, selects a direction, then changes it — all kept in the history', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto('/dashboard');
    await expect(page.getByTestId('proof-to-review').filter({ hasText: 'Label concepts' })).toContainText('choose your preferred direction');
    await page.goto(clientUrl());
    await expect(page.getByTestId('concept-card')).toHaveCount(2);
    await expect(page.getByTestId('concept-card').first().locator('img')).toBeVisible();
    const form = page.getByTestId('concept-form');
    await expect(form).toContainText('Select your preferred creative direction. This is not final approval for production.');

    // Preference: Concept A, with comments and a combination.
    await form.getByLabel('Concept A — Minimalist').check();
    await form.getByLabel('Rank for Concept A').selectOption('1');
    await form.getByText('Comments on Concept B (optional)').click();
    await form.getByLabel('What you like about Concept B').fill('The leaf illustration');
    await form.getByLabel('Why do you prefer it?').fill('Reads well on a small can');
    await form.getByLabel('Combine elements from different concepts').fill('Concept A layout with Concept B leaves');
    await form.getByRole('button', { name: 'Send my preference' }).click();
    await expect(page.getByText('Thank you — your preference has been sent to Red Cherry.')).toBeVisible();
    expect(await latestEmail(ADMIN, `Concept feedback — ${PROJECT}: Label concepts`)).toContain('Concept A — Minimalist');

    // Final selection: Concept B; then changed to Concept A.
    for (const label of ['Concept B — Botanical', 'Concept A — Minimalist']) {
      const f = page.getByTestId('concept-form');
      await f.getByLabel('The final selection for our organisation').check();
      await f.getByLabel(label).check();
      await f.getByRole('button', { name: 'Confirm our selected direction' }).click();
      await expect(page.getByText('Thank you — your selected direction has been sent to Red Cherry.')).toBeVisible();
    }
    await expect(page.getByText('Selected direction: Concept A — Minimalist.')).toBeVisible();
    const history = page.getByTestId('concept-response');
    await expect(history).toHaveCount(3);
    await expect(history.first()).toContainText('Final selection');
    await expect(history.first()).toContainText('Changed');
    await expect(history.nth(1)).toContainText('Replaced by a later response');
    await expect(history.nth(1)).toContainText('Concept B — Botanical');
    await expect(history.nth(2)).toContainText('Likes — The leaf illustration');
    await expect(page.getByText('Approve artwork')).toHaveCount(0);
    expect(await latestEmail(ADMIN, `Direction selected (changed) — ${PROJECT}: Label concepts`)).toContain('made the final selection');
  });

  test('Red Cherry develops the chosen concept into a normal artwork proof; selections close', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(adminUrl);
    await expect(page.getByText('Selected direction: Concept A — Minimalist.')).toBeVisible();
    await expect(page.locator('#responses').getByTestId('concept-response')).toHaveCount(3);
    await page.getByRole('button', { name: 'Develop Concept A into an artwork proof' }).click();
    await expect(page.getByText('Developed from Concept A — Minimalist')).toBeVisible();
    await expect(page.getByTestId('draft-file')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Publish version 1 for client review' })).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(clientUrl());
    await expect(client.getByText('Selections are closed')).toBeVisible();
    await expect(client.getByTestId('concept-form')).toHaveCount(0);
  });
});
