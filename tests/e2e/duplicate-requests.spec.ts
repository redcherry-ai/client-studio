import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, scanNow, signIn, textFile } from './helpers';

/* Enhancement E2c — "Request similar work" turns an earlier request into a new
   draft; nothing historical carries over and nothing is sent until the client
   submits. Red Cherry can start a repeat project. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const TITLE = `Autumn posts ${run}`;

test.describe.serial('request similar work', () => {
  let originalUrl = '';

  test('setup: a submitted request with template answers and a supporting file', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto('/requests/new');
    await page.getByLabel('Project name *').fill(TITLE);
    await page.getByLabel('Type of design work *').selectOption({ label: 'Social Media & Digital' });
    await page.getByLabel(/What do you need us to deliver/).fill('6 Instagram posts');
    await page.getByLabel(/How will the artwork be used/).fill('Instagram feed');
    await page.getByRole('button', { name: 'Save draft and continue' }).click();
    await expect(page).toHaveURL(/step=questions/);
    originalUrl = page.url().split('?')[0].replace('/edit', '');
    await page.waitForLoadState('networkidle');
    const q = page.getByTestId('brief-questions');
    await q.getByRole('group', { name: 'Platforms' }).getByLabel('Instagram').check();
    await q.getByLabel('Campaign objective *').fill('Launch the autumn menu');
    await q.getByLabel('How many designs? *').fill('6');
    await q.getByLabel('Publishing deadline').fill('2026-12-20');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page).toHaveURL(/step=brief/);
    await page.getByLabel('Describe the work').fill('Warm, cosy posts for the autumn menu with our seasonal drinks front and centre.');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page).toHaveURL(/step=files/);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('uploader-request_attachment').setInputFiles(textFile(`autumn-menu-${run}.pdf`, '%PDF-1.4 autumn menu'));
    await expect(page.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
    scanNow();
    await page.goto(`${originalUrl}/edit?step=review`);
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText('your request has been sent to Red Cherry')).toBeVisible();
  });

  test('the client copies it into a new draft, checks the flagged items and submits', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto(originalUrl);
    await page.getByRole('button', { name: 'Request similar work' }).click();
    const form = page.getByTestId('duplicate-form');
    await expect(form.getByLabel('Reuse the supporting files (no need to upload them again)')).toBeChecked();
    await form.getByRole('button', { name: 'Create draft' }).click();
    await expect(page).toHaveURL(/\/requests\/[0-9a-f-]+\/edit\?step=details&copied=1/);
    const draftUrl = page.url().split('?')[0];
    await expect(page.getByTestId('copied-notice')).toContainText(`It is based on “${TITLE}”`);
    await expect(page.getByLabel('Project name *')).toHaveValue(`${TITLE} (repeat)`);
    await expect(page.getByText('Please check — copied from the earlier request. Are the items and quantities still right?')).toBeVisible();
    await expect(page.getByLabel('Preferred completion date')).toHaveValue('');

    await page.goto(`${draftUrl}?step=questions`);
    const q = page.getByTestId('brief-questions');
    await expect(q.getByLabel('Campaign objective *')).toHaveValue('Launch the autumn menu');
    await expect(q.getByText('Please check — copied from the earlier request')).toHaveCount(2); // the number and the date

    await page.goto(`${draftUrl}?step=files`);
    await expect(page.getByTestId('reused-files')).toContainText(`autumn-menu-${run}.pdf`);

    await page.goto(`${draftUrl}?step=review`);
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText('your request has been sent to Red Cherry')).toBeVisible();
    await expect(page.getByText(`Based on an earlier request: ${TITLE}`)).toBeVisible();
    expect(await latestEmail(ADMIN, `New job request: ${TITLE} (repeat)`)).toContain('Tūī Coffee');
  });

  test('Red Cherry starts a repeat project from a previous one', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects');
    await page.getByTestId('project-row').first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/admin\/projects\/[0-9a-f-]+$/);
    await page.getByRole('button', { name: 'Start a repeat project' }).click();
    await page.getByLabel('New project title').fill(`Repeat job ${run}`);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await expect(page.getByRole('heading', { name: `Repeat job ${run}` })).toBeVisible();
    await expect(page.getByText('Repeat of')).toBeVisible();
  });
});
