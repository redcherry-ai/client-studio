import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { pngFile, signIn } from './helpers';

/* Enhancement E4c — storage dashboard. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';

test('Red Cherry sees storage by client and type, where the figures come from, and a read-only clean-up list; clients cannot', async ({ page, browser }) => {
  test.setTimeout(90_000);
  // A client stores something.
  const mere = await browser.newPage();
  await signIn(mere, MANAGER);
  await mere.goto('/brand');
  await mere.locator('#logos').getByText('Add to logo library').click();
  await mere.locator('#logos').getByTestId('add-asset-form').getByLabel('Name').fill(`Storage logo ${run}`);
  await mere.locator('#logos').getByTestId('uploader-brand').setInputFiles(pngFile(`storage-${run}.png`));
  await expect(mere.getByTestId('brand-asset').filter({ hasText: `Storage logo ${run}` })).toContainText('Awaiting Red Cherry check', { timeout: 15_000 });

  // Clients cannot open the storage page.
  await mere.goto('/admin/storage');
  await expect(mere.getByRole('heading', { name: 'Storage', exact: true })).toHaveCount(0);

  await signIn(page, ADMIN);
  await page.getByTestId('admin-sidebar').getByRole('link', { name: 'Storage' }).click();
  await expect(page).toHaveURL(/\/admin\/storage$/);
  await expect(page.getByTestId('storage-source')).toContainText('the storage service’s own record of stored files');
  await expect(page.getByTestId('storage-source')).toContainText('counted once');
  await expect(page.getByTestId('storage-by-client')).toContainText('Tūī Coffee Roasters (Demo)');
  await expect(page.getByTestId('storage-by-category')).toContainText('Brand Hub files');
  await expect(page.getByTestId('storage-cleanup')).toContainText('Nothing is deleted automatically');
  await expect(page.getByTestId('storage-cleanup').getByRole('button')).toHaveCount(0);   // no delete buttons
  await expect(page.getByTestId('storage-total')).toContainText('70% warning');

  await page.getByLabel('Allowance (GB)').fill('250');
  await page.getByRole('button', { name: 'Save allowance' }).click();
  await expect(page.getByText('Allowance saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('storage-total')).toContainText('of 250.0 GB');
  // Put it back for the other tests.
  await page.getByLabel('Allowance (GB)').fill('100');
  await page.getByRole('button', { name: 'Save allowance' }).click();
  await expect(page.getByText('Allowance saved.')).toBeVisible();
});
