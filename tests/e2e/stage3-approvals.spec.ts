import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Stage 3 — Milestone 5: client approval, approvals recorded by Red Cherry,
   Red Cherry internal approval, website launch. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const TITLE = `Autumn range ${run}`;

let projectUrl = '';
async function newArtworkProof(page: Page, title: string) {
  await page.goto(projectUrl);
  await page.locator('details', { has: page.getByTestId('new-proof-form') }).evaluate((d: HTMLDetailsElement) => { d.open = true; });
  await page.getByTestId('new-proof-form').getByLabel('Title').fill(title);
  await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
  await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  const url = page.url();
  await page.getByRole('button', { name: 'Start version 1' }).click();
  await page.getByTestId('uploader-proof').setInputFiles(textFile(`${title.replace(/\W+/g, '-')}-${run}.pdf`, `%PDF-1.4 ${title}`));
  await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  scanNow();
  await page.reload();
  await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();
  return url;
}
const reviewOf = (adminUrl: string) => adminUrl.replace('/admin/projects/', '/projects/');

test.describe.serial('approvals', () => {
  let cardUrl = '';

  test('a change request blocks approval until Red Cherry resolves it; then the approver approves with the confirmation box', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    projectUrl = page.url().split('?')[0];
    cardUrl = await newArtworkProof(page, 'Gift card');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewOf(cardUrl));
    await client.getByLabel('Your feedback').fill('Please use the darker green.');
    await client.getByRole('button', { name: 'Send change request on version 1' }).click();
    await expect(client.getByText('your change request has been sent')).toBeVisible();
    await expect(client.locator('#approval')).toContainText('open change request');
    await expect(client.getByRole('button', { name: 'Approve artwork' })).toHaveCount(0);

    await page.goto(cardUrl);
    await page.locator('#feedback').getByTestId('feedback').first().getByRole('button', { name: 'Mark resolved' }).click();
    await expect(page.locator('#feedback').getByTestId('feedback').first()).toContainText('Resolved');

    await client.reload();
    await client.getByRole('button', { name: 'Approve artwork' }).click();
    const form = client.getByTestId('approve-form');
    await expect(form).toContainText('I confirm that I have reviewed the artwork files');
    await expect(form).toContainText('Approval type');
    await form.getByRole('button', { name: /Confirm (artwork|website) approval/ }).click();
    await expect(form.getByText('Please tick the confirmation box first.')).toBeVisible();
    await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
    await form.getByRole('button', { name: /Confirm (artwork|website) approval/ }).click();
    await expect(client.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();
    await client.reload();
    await expect(client.getByTestId('approval-record')).toContainText('Approved by Mere Walker in the portal');
    await expect(client.getByText('This has been approved. Thank you!')).toBeVisible();

    expect(await latestEmail(ADMIN, `Artwork approved — ${TITLE}: Gift card v1`)).toContain('Mere Walker');
    expect(await latestEmail(MANAGER, `Artwork approval confirmed — Gift card (${TITLE})`)).toContain('Approval type: Client Approval');
  });

  test('Red Cherry records a client approval received by phone; it is labelled and attributed separately', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    const url = await newArtworkProof(page, 'Loyalty stamp');
    await page.getByText('Record a client approval received outside the portal').click();
    const form = page.getByTestId('record-approval-form');
    await form.getByLabel('How did it come in?').selectOption('phone');
    await form.getByLabel('From whom (name and role)').fill('Mere Walker (owner)');
    await form.getByLabel('Received').fill(await page.evaluate(() => {
      const d = new Date(Date.now() - 60_000); // a minute ago, in the browser's local time
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    }));
    await form.getByLabel('Evidence / notes').fill('Called at 10:15, happy with v1.');
    await form.getByRole('button', { name: 'Record client approval' }).click();
    await expect(page.getByText('Client approval recorded.')).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewOf(url));
    const rec = client.getByTestId('approval-record');
    await expect(rec).toContainText('Client approval · recorded by Red Cherry');
    await expect(rec).toContainText('phone call');
    await expect(rec).toContainText('Mere Walker (owner)');
  });

  test('Red Cherry’s own approval is recorded separately and does not replace client sign-off', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    const url = await newArtworkProof(page, 'Window decal');
    await page.locator('summary', { hasText: 'Approve for Red Cherry' }).click();
    const form = page.getByTestId('internal-approval-form');
    await expect(form).toContainText('does not replace the client’s');
    await form.getByLabel('I approve version 1 on behalf of Red Cherry.').check();
    await form.getByRole('button', { name: 'Confirm internal approval' }).click();
    await expect(page.getByText('Red Cherry approval recorded.')).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewOf(url));
    await expect(client.getByTestId('approval-record')).toContainText('Red Cherry approval');
    await expect(client.getByText('Awaiting client review').first()).toBeVisible();
    await expect(client.getByRole('button', { name: 'Approve artwork' })).toBeVisible();
  });

  test('website: the client approves the exact deployment; Red Cherry completes the checklist and launches', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await page.locator('details', { has: page.getByTestId('new-proof-form') }).evaluate((d: HTMLDetailsElement) => { d.open = true; });
    const nf = page.getByTestId('new-proof-form');
    await nf.getByLabel('What are you sending for review?').selectOption('website_preview');
    await nf.getByLabel('Title').fill('Website');
    await nf.getByLabel('Staging site').fill('https://tui-autumn.example.co.nz');
    await nf.getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    const siteUrl = page.url();
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByLabel('Preview URL').fill('https://tui-autumn.example.co.nz/');
    await page.getByLabel('Deployment / release reference').fill(`dpl_${run}`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();
    await expect(page.locator('#launch')).toContainText('opens once the website is approved');

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewOf(siteUrl.split('?')[0]));
    await client.getByRole('button', { name: 'Approve website' }).click();
    const form = client.getByTestId('approve-form');
    await expect(form).toContainText('website preview identified above');
    await expect(form).toContainText(`dpl_${run}`);
    await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
    await form.getByRole('button', { name: /Confirm (artwork|website) approval/ }).click();
    await expect(client.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();
    await client.reload();
    await expect(client.getByTestId('approval-record')).toContainText(`deployment dpl_${run}`);

    await page.goto(siteUrl.split('?')[0]);
    const checklist = page.getByTestId('launch-checklist').getByRole('checkbox');
    await expect(checklist).toHaveCount(9);
    for (let i = 0; i < 9; i++) {
      await checklist.nth(i).check();
      await expect(checklist.nth(i)).toBeChecked();
    }
    await page.getByRole('button', { name: 'Mark ready for launch' }).click();
    await expect(page.locator('#launch')).toContainText('Ready for launch');
    await page.getByLabel('Live address').fill('https://www.tuicoffee.example.co.nz');
    await page.getByRole('button', { name: 'Mark as launched' }).click();
    await expect(page.locator('#launch')).toContainText('Launched');
    expect(await latestEmail(MANAGER, `Your website is live: Website — ${TITLE}`)).toContain('https://www.tuicoffee.example.co.nz');
  });
});
