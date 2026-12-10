import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { pngFile, scanNow, signIn, textFile } from './helpers';

/* Click any file icon to preview it: images, CSV, text and logo/design files. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';

async function share(page: Page, file: string) {
  await page.getByLabel('Type').selectOption('client_document');
  await page.getByLabel('Share with the client once the security check passes').setChecked(true);
  await page.getByTestId('uploader-client_document').setInputFiles(file);
  await expect(page.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
}

test('a client opens image, CSV, text and EPS previews from the file icons; another organisation cannot', async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(`Viewer test ${run}`);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  const projectId = page.url().split('/admin/projects/')[1].split('?')[0];
  await share(page, pngFile(`photo-${run}.png`));
  await share(page, textFile(`prices-${run}.csv`, 'Item,Price\n"Flat white, large",5.50\n<script>alert(1)</script>,0\n'));
  await share(page, textFile(`notes-${run}.txt`, 'Use the darker cherry red.\n<b>not bold</b>\n'));
  await share(page, textFile(`logo-${run}.eps`, '%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 120 60\n0.7 0 0 setrgbcolor 0 0 120 60 rectfill showpage\n'));
  await share(page, textFile(`brief-${run}.docx`, 'not really a docx'));
  scanNow();

  const client = await browser.newPage();
  await signIn(client, MANAGER);
  await client.goto(`/projects/${projectId}`);
  const row = (name: string) => client.getByTestId('project-file').filter({ hasText: name });
  await expect(row(`brief-${run}.docx`).getByTestId('file-preview-link')).toHaveCount(0); // no preview for Word files
  const href = async (name: string) => (await row(name).getByTestId('file-preview-link').getAttribute('href'))!;

  await client.goto(await href(`photo-${run}.png`));
  await expect(client.getByTestId('preview-image')).toBeVisible();
  await expect.poll(() => client.getByTestId('preview-image').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(1);

  await client.goto(`/projects/${projectId}`);
  await client.goto(await href(`prices-${run}.csv`));
  const table = client.getByTestId('preview-table');
  await expect(table.getByRole('cell', { name: 'Flat white, large' })).toBeVisible();
  await expect(table.getByRole('cell', { name: '<script>alert(1)</script>' })).toBeVisible(); // shown as text, not run

  await client.goto(`/projects/${projectId}`);
  await client.goto(await href(`notes-${run}.txt`));
  await expect(client.getByTestId('preview-text')).toContainText('<b>not bold</b>');

  await client.goto(`/projects/${projectId}`);
  const epsView = await href(`logo-${run}.eps`);
  await client.goto(epsView);
  for (let i = 0; i < 12 && !(await client.getByTestId('preview-page').count()); i++) { scanNow(); await client.reload(); }
  await expect(client.getByTestId('preview-page')).toHaveCount(1);
  await expect.poll(() => client.getByTestId('preview-page').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);

  const other = await browser.newPage();
  await signIn(other, OTHER_ORG);
  expect((await other.goto(epsView))!.status()).toBe(404);
});
