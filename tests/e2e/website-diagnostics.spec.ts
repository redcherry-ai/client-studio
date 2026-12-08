import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, signIn } from './helpers';

/* Enhancement E3c — website feedback with device and browser details (spec §9).
   Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const TITLE = `Website refresh ${run}`;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const linkIn = (mail: string) => /https?:\/\/\S+\/projects\/[0-9a-f-]+\/proofs\/[0-9a-f-]+/.exec(mail)![0];

test('device details: captured only on request, labelled by source, correctable, and private URL parameters are removed', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(TITLE);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  const form = page.getByTestId('new-proof-form');
  await form.getByLabel('What are you sending for review?').selectOption('website_preview');
  await form.getByLabel('Title').fill('Website');
  await form.getByLabel('Staging site').fill('https://tui-preview.example.co.nz');
  await form.getByRole('button', { name: 'Create proof' }).click();
  await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  const adminUrl = page.url();
  await page.getByRole('button', { name: 'Start version 1' }).click();
  await page.getByLabel('Preview URL').fill('https://tui-preview.example.co.nz/');
  await page.getByLabel('Deployment / release reference').fill(`dpl_${run}`);
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved')).toBeVisible();
  await page.getByLabel('Page name').fill('Menu');
  await page.getByLabel('Path').fill('/menu');
  await page.getByRole('button', { name: 'Add page' }).click();
  await expect(page.getByTestId('website-page')).toContainText('/menu');
  await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();
  const url = linkIn(await latestEmail(MANAGER, `Your Red Cherry website preview is ready for review — Website (${TITLE})`));

  // The client reviews on a phone.
  const ctx = await browser.newContext({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const client = await ctx.newPage();
  await signIn(client, MANAGER);
  await client.goto(url);
  const items = client.getByTestId('feedback-item');
  await items.nth(0).getByLabel('What should change?').fill('Prices are cut off.');

  const d1 = items.nth(0).getByTestId('diagnostics-fields');
  await d1.locator('summary').click();
  await expect(d1).toContainText('no browsing history');
  await expect(d1.getByLabel('Browser', { exact: true })).toHaveCount(0); // nothing is filled in until the client says so
  await d1.getByLabel('Yes', { exact: true }).check();
  await expect(d1.getByLabel('Device', { exact: true })).toHaveValue('phone');
  await expect(d1.getByLabel('Browser', { exact: true })).toHaveValue('Safari 18');
  await expect(d1.getByLabel('Operating system')).toHaveValue('iOS 18');
  await expect(d1.getByLabel('Window width')).toHaveValue('390');
  await d1.getByLabel('Browser', { exact: true }).fill('Chrome 131'); // the client corrects one value
  await d1.getByLabel('Steps to see the problem (optional)').fill('Open the menu page and scroll to drinks.');

  await client.getByRole('button', { name: 'Add another page item' }).click();
  await items.nth(1).getByLabel('Which page?').selectOption('url');
  await items.nth(1).getByLabel('Page link').fill('https://tui-preview.example.co.nz/contact?token=abc123&utm_source=mail&tab=2');
  await items.nth(1).getByLabel('What should change?').fill('Map does not load.');
  const d2 = items.nth(1).getByTestId('diagnostics-fields');
  await d2.locator('summary').click();
  await d2.getByLabel('No, on another device').check();
  await expect(d2.getByLabel('Browser', { exact: true })).toHaveValue('');
  await d2.getByLabel('Device', { exact: true }).selectOption('desktop');
  await d2.getByLabel('Browser', { exact: true }).fill('Firefox 133');

  await client.getByRole('button', { name: 'Send change request on version 1' }).click();
  await expect(client.getByText('your change request has been sent')).toBeVisible();
  const views = client.getByTestId('feedback').first().getByTestId('feedback-item-view');
  await expect(views).toHaveCount(2);
  const v1 = views.filter({ hasText: 'Prices are cut off.' }).getByTestId('diagnostics');
  await expect(v1).toContainText('Seen on the device used to send this');
  await expect(v1).toContainText('Phone(captured from client studio)');
  await expect(v1).toContainText('Chrome 131(supplied by the client)');
  await expect(v1).toContainText('390 × 844 px(captured from client studio)');
  await expect(v1).toContainText('Open the menu page and scroll to drinks.');
  const v2 = views.filter({ hasText: 'Map does not load.' });
  await expect(v2).toContainText('https://tui-preview.example.co.nz/contact?tab=2');
  await expect(v2).not.toContainText('abc123');
  await expect(v2).not.toContainText('utm_source');
  await expect(v2.getByTestId('diagnostics')).toContainText('Seen on a different device');
  await expect(v2.getByTestId('diagnostics')).toContainText('Desktop computer(supplied by the client)');

  // The client corrects the details later; the original is kept.
  await views.filter({ hasText: 'Prices are cut off.' }).getByRole('button', { name: 'Correct device details' }).click();
  const fix = client.getByTestId('correct-diagnostics');
  await fix.getByLabel('Operating system').fill('iOS 17');
  await fix.getByRole('button', { name: 'Save details' }).click();
  await expect(fix).toHaveCount(0);
  await expect(v1).toContainText('iOS 17(supplied by the client)');
  await expect(v1).toContainText('Phone(captured from client studio)'); // unchanged values keep their source
  await expect(v1).toContainText('Corrected');
  await expect(v1).toContainText('Earlier details (1)');
  expect(await client.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await ctx.close();

  expect(await latestEmail(ADMIN, `Device details updated — ${TITLE}: Website`)).toContain('original details are kept');
  await page.goto(adminUrl);
  const adminView = page.locator('#feedback').getByTestId('diagnostics').filter({ hasText: 'iOS 17' });
  await expect(adminView).toContainText('Chrome 131(supplied by the client)');
  await expect(page.locator('#feedback')).not.toContainText('abc123');
  await expect(page.getByRole('button', { name: 'Correct device details' })).toHaveCount(0);
});
