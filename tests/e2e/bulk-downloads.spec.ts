import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { scanNow, signIn, textFile } from './helpers';

/* Enhancement E4e — bulk downloads built in the browser. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';

async function adminUpload(page: Page, type: string, file: string) {
  await page.getByLabel('Type').selectOption(type);
  if (type !== 'working_file') await page.getByLabel('Share with the client once the security check passes').setChecked(true);
  await page.getByTestId(`uploader-${type}`).setInputFiles(file);
  await expect(page.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
}

test('a client downloads all shared files as one ZIP with a manifest; internal files are never in it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(`Bundle test ${run}`);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  const projectId = page.url().split('/admin/projects/')[1].split('?')[0];
  await adminUpload(page, 'client_document', textFile(`menu-${run}.pdf`, '%PDF-1.4 menu'));
  await adminUpload(page, 'deliverable', textFile(`logo-${run}.pdf`, '%PDF-1.4 logo'));
  await adminUpload(page, 'working_file', textFile(`layers-${run}.pdf`, '%PDF-1.4 internal layers'));
  scanNow();
  await page.reload();
  await expect(page.getByTestId('project-file').filter({ hasText: `layers-${run}` }).getByRole('link', { name: 'Download' })).toBeVisible();

  const client = await browser.newPage();
  await signIn(client, MANAGER);
  await client.goto(`/projects/${projectId}`);
  await expect(client.getByText(`layers-${run}`)).toHaveCount(0);
  const [download] = await Promise.all([
    client.waitForEvent('download'),
    client.getByTestId('bundle-download').getByRole('button', { name: 'Download all as ZIP' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`Bundle test ${run}\\.zip$`));
  const zip = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
  expect(Object.keys(zip).sort()).toEqual(['MANIFEST.txt', `logo-${run}.pdf`, `menu-${run}.pdf`].sort());
  expect(strFromU8(zip[`menu-${run}.pdf`])).toBe('%PDF-1.4 menu');
  const manifest = strFromU8(zip['MANIFEST.txt']);
  expect(manifest).toContain(`Bundle test ${run}`);
  expect(manifest).toContain(`logo-${run}.pdf\t`);
  expect(manifest).not.toContain('layers');
  await expect(client.getByTestId('bundle-download').getByRole('status')).toContainText('Done');

  // Asking the API directly for the internal file gets nothing signed for it.
  const internalId = await page.getByTestId('project-file').filter({ hasText: `layers-${run}` }).getByRole('link', { name: 'Download' })
    .getAttribute('href').then((h) => h!.split('/')[3]);
  const res = await client.request.post(`/api/projects/${projectId}/bundle`, { data: { fileIds: [internalId] } });
  expect(res.status()).toBe(404);
  expect(JSON.stringify(await res.json())).not.toContain('layers');

  // Red Cherry's own bundle includes the internal file.
  const [adminZip] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('bundle-download').getByRole('button', { name: 'Download all as ZIP' }).click(),
  ]);
  expect(Object.keys(unzipSync(new Uint8Array(readFileSync((await adminZip.path())!))))).toContain(`layers-${run}.pdf`);
});
