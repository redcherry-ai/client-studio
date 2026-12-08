import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, pngFile, scanNow, signIn } from './helpers';

/* Enhancement E4b — onboarding checklists. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const JO = 'jo@harbour-physio.test';

test('Red Cherry gives a client a checklist; the client uploads into the Brand Hub and completes it; Red Cherry is told', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/onboarding');
  await page.getByLabel('Name').fill(`Welcome ${run}`);
  await page.getByRole('button', { name: 'Create checklist' }).click();
  await expect(page.getByText('Checklist created.')).toBeVisible();
  const tpl = page.getByTestId('onboarding-template').filter({ hasText: `Welcome ${run}` });
  const add = async (title: string, kind: string, optional = false) => {
    const f = tpl.getByTestId('add-onboarding-item');
    await f.getByLabel('Item title').fill(title);
    await f.getByLabel('Item type').selectOption(kind);
    if (optional) await f.getByLabel(/Needed/).uncheck();
    await f.getByRole('button', { name: 'Add item' }).click();
    await expect(tpl).toContainText(title);
  };
  await add('Upload your logo', 'upload');
  await add('Billing contact', 'task');
  await add('Read the approvals guide', 'confirm', true);

  await page.goto('/admin/organisations');
  await page.getByRole('link', { name: 'Harbour Physio (Demo)' }).first().click();
  const card = page.getByTestId('admin-onboarding');
  await expect(card.getByRole('heading', { name: 'Getting-started checklist' })).toBeVisible();
  const assign = card.getByRole('button', { name: 'Give this client the checklist' });
  if (await assign.isVisible()) {   // a re-run on the same database may still have the previous run's list open
    await card.getByLabel('Checklist').selectOption({ label: `Welcome ${run}` });
    await assign.click();
    await expect(card.getByText('Upload your logo')).toBeVisible();   // the form is replaced by the live task list
    expect(await latestEmail(JO, 'Getting started with Red Cherry')).toContain('Nothing on the list stops you sending job requests');
  }

  // The client.
  const jo = await browser.newPage();
  await signIn(jo, JO);
  await jo.getByTestId('onboarding-action').click();
  await expect(jo).toHaveURL(/\/onboarding$/);
  await expect(jo.getByText('never stop you sending job requests')).toBeVisible();
  const task = (t: string) => jo.getByTestId('onboarding-task').filter({ hasText: t });
  await expect(task('Read the approvals guide')).toContainText('Optional');

  await task('Upload your logo').getByTestId(/uploader-onboarding-/).setInputFiles(pngFile(`harbour-logo-${run}.png`));
  await expect(task('Upload your logo')).toHaveAttribute('data-status', 'done', { timeout: 20_000 });
  await expect(task('Upload your logo')).toContainText('awaiting Red Cherry’s check');

  await task('Billing contact').getByLabel('Notes for “Billing contact”').fill('Accounts team: accounts@harbour.example');
  await task('Billing contact').getByRole('button', { name: 'Mark as done' }).click();
  await expect(task('Billing contact')).toHaveAttribute('data-status', 'done');
  await expect(task('Billing contact')).toContainText('accounts@harbour.example');
  await task('Read the approvals guide').getByRole('button', { name: 'Not applicable' }).click();
  await expect(jo.getByText(/All done/)).toBeVisible();

  scanNow();
  await jo.goto('/brand');
  await expect(jo.getByText(`harbour-logo-${run}`).first()).toBeVisible();

  expect(await latestEmail(ADMIN, 'Onboarding complete — Harbour Physio (Demo)')).toContain('Brand Hub');
  await page.reload();
  await expect(page.getByTestId('admin-onboarding')).toContainText('completed');
  await expect(page.getByTestId('admin-onboarding')).toContainText('accounts@harbour.example');
});
