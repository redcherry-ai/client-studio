import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { scanNow, signIn, textFile } from './helpers';

/* Enhancement E3a — approval checklists. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const LIST = `Signage checklist ${run}`;

test.describe.serial('approval checklists', () => {
  let proofUrl = '';

  test('Red Cherry builds and publishes a checklist; category defaults are listed', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/proofs');
    await page.getByRole('main').getByRole('link', { name: 'Approval checklists' }).click();
    await expect(page.getByRole('heading', { name: 'Approval checklists' })).toBeVisible();
    // Seeded starter checklists are the defaults for their categories.
    await expect(page.getByLabel('Packaging & Labels: client checklist')).toHaveValue(/[0-9a-f-]{36}/);
    await expect(page.getByLabel('Packaging & Labels: client checklist').locator('option:checked')).toHaveText('Packaging approval checklist');

    await page.getByLabel('Name').fill(LIST);
    await page.getByRole('button', { name: 'Create checklist' }).click();
    await expect(page).toHaveURL(/\/admin\/checklists\/[0-9a-f-]+$/);
    const add = page.getByTestId('add-item-form');
    await add.getByLabel('Item', { exact: true }).fill('Sign wording checked');
    await add.getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByTestId('checklist-row')).toHaveCount(1);
    await add.getByLabel('Item', { exact: true }).fill('Mounting height confirmed');
    await add.getByLabel('Can be marked not applicable').check();
    await add.getByLabel('Reason required when not applicable').check();
    await add.getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByTestId('checklist-row')).toHaveCount(2);
    await expect(page.getByTestId('checklist-row').nth(1)).toContainText('N/A with reason');
    await expect(page.getByTestId('approval-checklist')).toContainText('Mounting height confirmed');
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByText('Published v1')).toBeVisible();
  });

  test('the checklist is chosen on a proof, then the approver must complete it before approving', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(`Shopfront sign ${run}`);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await page.locator('details', { has: page.getByTestId('new-proof-form') }).evaluate((d: HTMLDetailsElement) => { d.open = true; });
    await page.getByTestId('new-proof-form').getByLabel('Title').fill('Window decal');
    await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    proofUrl = page.url();
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByTestId('proof-checklists').locator('summary').click();
    await page.getByLabel('Client approval checklist').selectOption({ label: LIST });
    await page.getByRole('button', { name: 'Save checklists' }).click();
    await expect(page.getByText('These checklists apply from the next version you publish.')).toBeVisible();
    await page.getByTestId('uploader-proof').setInputFiles(textFile(`decal-${run}.pdf`, '%PDF-1.4 decal'));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(proofUrl.replace('/admin/projects/', '/projects/'));
    await client.getByRole('button', { name: 'Approve artwork' }).click();
    const form = client.getByTestId('approve-form');
    const list = form.getByTestId('approval-checklist');
    await expect(list).toContainText(LIST);
    await expect(list).toContainText('not a substitute for technical preflight');
    await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0); // nothing pre-ticked
    await form.getByLabel('I have reviewed version 1 and agree with the statement above.').check();
    await form.getByRole('button', { name: 'Confirm artwork approval' }).click();
    await expect(form.getByText('Please confirm “Sign wording checked” on the checklist first.')).toBeVisible();

    await list.getByLabel('Sign wording checked', { exact: true }).check();
    await list.getByLabel('Mounting height confirmed: not applicable').check();
    await form.getByRole('button', { name: 'Confirm artwork approval' }).click();
    await expect(form.getByText('Please say why “Mounting height confirmed” is not applicable.')).toBeVisible();
    await list.getByLabel('Why “Mounting height confirmed” is not applicable').fill('Decal goes on the glass, no mounting');
    await form.getByRole('button', { name: 'Confirm artwork approval' }).click();
    await expect(client.getByText('Approved. Thank you — Red Cherry has been told.')).toBeVisible();

    await client.reload();
    const answers = client.getByTestId('checklist-answers');
    await answers.locator('summary').click();
    await expect(answers).toContainText(`${LIST} v1`);
    await expect(answers).toContainText('✓ Sign wording checked');
    await expect(answers).toContainText('N/A Mounting height confirmed — Decal goes on the glass, no mounting');

    await page.goto(proofUrl);
    await page.getByTestId('checklist-answers').locator('summary').click();
    await expect(page.getByTestId('checklist-answers')).toContainText('Decal goes on the glass');
  });
});
