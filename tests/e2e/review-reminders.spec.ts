import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Enhancement E4d — review reminders. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';

test('Red Cherry sets a proof’s reminder schedule, pauses it, sends one by hand and sees the history; the approver gets the approval reminder', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto('/admin/projects/new');
  await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
  await page.getByLabel('Project title').fill(`Reminder test ${run}`);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\?created=1/);
  await page.getByTestId('new-proof-form').getByLabel('Title').fill(`Poster ${run}`);
  await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
  await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Start version 1' }).click();
  await page.getByTestId('uploader-proof').setInputFiles(textFile(`poster-${run}.pdf`, '%PDF-1.4 poster'));
  await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  await page.getByLabel('Feedback requested by (optional)').fill('2030-01-15');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText(/saved/i).first()).toBeVisible();
  scanNow();
  await page.reload();
  await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
  await expect(page.getByText('Version 1 published.')).toBeVisible();

  const card = page.getByTestId('proof-reminders');
  await expect(card).toContainText('on the review date, then 3 days late, then 7 days late');
  await card.getByLabel('Different for this proof').check();
  await card.getByLabel('Days after the review date').fill('1, 4');
  await card.getByLabel('Pause reminders for this proof').check();
  await card.getByRole('button', { name: 'Save reminder settings' }).click();
  await expect(card.getByText('Reminder settings saved.')).toBeVisible();
  await page.reload();
  await expect(card).toContainText('Paused');
  await expect(card).toContainText('1 day late, then 4 days late');

  // A bad schedule is explained, not saved.
  await card.getByLabel('Days after the review date').fill('1, 2, 3, 4');
  await card.getByRole('button', { name: 'Save reminder settings' }).click();
  await expect(card.getByText('Use one to three numbers of days')).toBeVisible();

  // Sent by hand, even while paused; not twice in an hour.
  await card.getByRole('button', { name: 'Send a reminder now' }).click();
  await expect(card.getByText(/Reminder sent to \d+ (person|people)\./)).toBeVisible();
  expect(await latestEmail(MANAGER, `Reminder: Poster ${run} v1 is waiting for your approval or changes`)).toContain('designated approver');
  await page.reload();
  await expect(page.getByTestId('reminder-history')).toContainText('Sent by Red Cherry');
  await card.getByRole('button', { name: 'Send a reminder now' }).click();
  await expect(card.getByText('A reminder was sent in the last hour.')).toBeVisible();

  // Organisation defaults live on the client page.
  await page.goto('/admin/organisations');
  await page.getByRole('link', { name: 'Tūī Coffee Roasters (Demo)' }).first().click();
  const org = page.getByTestId('org-reminders-form');
  await expect(org.getByLabel('Days after the review date')).toHaveValue('0, 3, 7');
  await org.getByRole('button', { name: 'Save reminder defaults' }).click();
  await expect(org.getByText('Reminder defaults saved.')).toBeVisible();
});
