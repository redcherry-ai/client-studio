import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { scanNow, signIn, textFile } from './helpers';

/* Enhancement E4a — Action Centre, administrator sidebar, client "Your actions". Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const TITLE = `Shop signage ${run}`;

test('client work shows up in the Action Centre; seeing it is not completing it; resolving removes it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(TITLE);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  await page.getByTestId('new-proof-form').getByLabel('Title').fill(`Sign ${run}`);
  await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
  await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  const adminProof = page.url();
  await page.getByRole('button', { name: 'Start version 1' }).click();
  await page.getByTestId('uploader-proof').setInputFiles(textFile(`sign-${run}.pdf`, '%PDF-1.4 sign'));
  await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  scanNow();
  await page.reload();
  await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();

  // The client sees it under "Your actions" and comments.
  const client = await browser.newPage();
  await signIn(client, MANAGER);
  await expect(client.getByRole('heading', { name: 'Your actions' })).toBeVisible();
  await client.getByTestId('proof-to-review').filter({ hasText: `Sign ${run}` }).click();
  await client.getByLabel('Just a comment').check();
  await client.getByLabel('Your feedback').fill('Could the opening hours be bigger?');
  await client.getByRole('button', { name: /Send comment/ }).click();
  await expect(client.getByText(/comment has been sent/)).toBeVisible();

  // Red Cherry: sidebar → Action Centre.
  await page.goto('/admin');
  await page.getByTestId('admin-sidebar').getByRole('link', { name: 'Action Centre' }).click();
  await expect(page).toHaveURL(/\/admin\/actions$/);
  await expect(page.getByTestId('admin-sidebar').getByRole('link', { name: 'Action Centre' })).toHaveAttribute('aria-current', 'page');
  await page.getByTestId('filter-feedback').click();
  const item = page.getByTestId('action-item').filter({ hasText: `Comment on Sign ${run}` });
  await expect(item).toContainText('New');
  await expect(item).toContainText('Tūī Coffee Roasters (Demo)');
  await item.getByRole('button', { name: 'Mark seen' }).click();
  await expect(item).toBeVisible();
  await expect(item).not.toContainText('New');

  await item.getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(new RegExp(`${adminProof.split('/').pop()}#feedback$`));
  await page.locator('#feedback').getByTestId('feedback').first().getByRole('button', { name: 'Mark resolved' }).click();
  await expect(page.locator('#feedback').getByTestId('feedback').first()).toContainText('Resolved');
  await page.goto('/admin/actions?cat=feedback');
  await expect(page.getByTestId('action-item').filter({ hasText: `Comment on Sign ${run}` })).toHaveCount(0);

  // On a phone the sidebar becomes a menu, with no sideways scrolling.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/actions');
  await expect(page.getByTestId('admin-sidebar')).toBeHidden();
  await page.getByTestId('admin-menu').locator('summary').click();
  await expect(page.getByTestId('admin-menu').getByRole('link', { name: 'Projects' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
