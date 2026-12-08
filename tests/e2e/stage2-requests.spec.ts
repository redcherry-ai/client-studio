import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, pngFile, scanNow, signIn, textFile } from './helpers';

/*
 * Stage 2 — Milestone 2: job requests with the three briefing methods,
 * resumable uploads + real ClamAV scanning, mood boards, admin processing.
 * Fictional organisations and projects only.
 */
const run = randomBytes(3).toString('hex');
const MANAGER = 'mere@tui-coffee.test';
const ADMIN = 'studio-admin@redcherry.test';
const ADMIN_EMAIL = 'studio-admin@redcherry.test';

async function startRequest(page: Page, title: string) {
  await page.goto('/requests/new');
  await page.getByLabel('Project name *').fill(title);
  await page.getByLabel('Type of design work *').selectOption({ label: 'Print Design' });
  await page.getByLabel(/What do you need us to deliver/).fill('A5 flyer as a print-ready PDF');
  await page.getByLabel(/How will the artwork be used/).fill('Handed out in store');
  await page.getByRole('button', { name: 'Save draft and continue' }).click();
  // v1.5 E2b: "About this job" (template questions) comes next; Print Design offers a choice of templates.
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]+\/edit\?step=questions/);
  await expect(page.getByTestId('template-chooser')).toBeVisible();
  await page.getByRole('link', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/requests\/[0-9a-f-]+\/edit\?step=brief/);
  return page.url().match(/requests\/([0-9a-f-]+)/)![1];
}

test.describe.serial('job requests', () => {
  let writtenId = '';
  let visualId = '';
  let bothId = '';

  test('written brief only: draft → upload → scanned → review → submit → admin emailed', async ({ page }) => {
    await signIn(page, MANAGER);
    writtenId = await startRequest(page, `Written brief ${run}`);
    await page.getByLabel('Describe the work').fill('A friendly spring flyer announcing our new seasonal menu, in our usual brand colours.');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await expect(page).toHaveURL(/step=files/);

    await page.getByTestId('uploader-request_attachment').setInputFiles(textFile(`brand-guide-${run}.pdf`, '%PDF-1.4 brand guidelines'));
    await expect(page.getByText(`brand-guide-${run}.pdf`).first()).toBeVisible();
    await expect(page.getByText('Security check in progress').first()).toBeVisible({ timeout: 15_000 });
    scanNow();
    await page.reload();
    await expect(page.getByRole('link', { name: 'Download' })).toBeVisible();

    await page.getByRole('link', { name: 'Continue to review' }).click();
    await expect(page.getByText('A friendly spring flyer')).toBeVisible();
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText('your request has been sent to Red Cherry')).toBeVisible();
    await expect(page.getByText('does not confirm that the work is accepted')).toBeVisible();

    const mail = await latestEmail(ADMIN_EMAIL, `Written brief ${run}`);
    expect(mail).toContain('Brief: Written brief');
    expect(mail).toContain('Attachments: 1');
  });

  test('visual mood board only: no long description needed; upload, preview, reorder, notes, save and reopen', async ({ page }) => {
    await signIn(page, MANAGER);
    visualId = await startRequest(page, `Mood board brief ${run}`);
    await page.getByText('Visual mood board', { exact: true }).click();
    await page.getByLabel('Web address').fill('https://www.pinterest.com/pin/spring-flyer-idea/');
    await page.getByLabel('What do you like about it? (optional)').fill('Soft greens');
    await page.getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByTestId('moodboard-item')).toHaveCount(1);

    await page.getByTestId('uploader-moodboard_image').setInputFiles([pngFile(`inspo-a-${run}.png`), pngFile(`inspo-b-${run}.png`)]);
    await expect(page.getByTestId('moodboard-item')).toHaveCount(3, { timeout: 20_000 });
    scanNow();
    await page.reload();
    const firstImg = page.getByTestId('moodboard-item').locator('img').first();
    await expect(firstImg).toBeVisible();
    await expect.poll(() => firstImg.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0); // safe private preview loads

    // Accessible reordering: move the link (item 1) later.
    await page.getByRole('button', { name: 'Move item 1 later' }).click();
    await expect(page.getByTestId('moodboard-item').nth(1).getByText('pinterest.com', { exact: true })).toBeVisible();

    // Notes on an item.
    const item = page.getByTestId('moodboard-item').first();
    await item.getByLabel('What do you love about this example?').fill('The layout and white space');
    await item.getByRole('button', { name: 'Save notes' }).click();
    await expect(item.getByRole('button', { name: 'Save notes' })).toHaveCount(0);

    // Save draft, leave, reopen: board and order kept.
    await page.getByRole('button', { name: 'Save draft' }).click();
    await page.goto('/requests');
    await page.getByRole('link', { name: `Mood board brief ${run}` }).click();
    await page.goto(`/requests/${visualId}/edit?step=brief`);
    await expect(page.getByTestId('moodboard-item')).toHaveCount(3);
    await expect(page.getByTestId('moodboard-item').nth(1).getByText('pinterest.com', { exact: true })).toBeVisible();
    await expect(page.getByTestId('moodboard-item').first().getByLabel('What do you love about this example?')).toHaveValue('The layout and white space');

    await page.goto(`/requests/${visualId}/edit?step=review`);
    await expect(page.getByText('Still needed')).toHaveCount(0);
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText('your request has been sent to Red Cherry')).toBeVisible();
    expect(await latestEmail(ADMIN_EMAIL, `Mood board brief ${run}`)).toContain('Mood board: 3 inspiration items');
  });

  test('both: missing pieces are listed before submitting; switching method keeps content', async ({ page }) => {
    await signIn(page, MANAGER);
    const id = await startRequest(page, `Both brief ${run}`);
    bothId = id;
    await page.getByText('Both', { exact: true }).click();
    await page.getByLabel('Describe the work').fill('Short description of a logo refresh for our coffee cart and cups.');
    await page.getByText('Written brief', { exact: true }).click();
    await page.getByText('Both', { exact: true }).click();
    await expect(page.getByLabel('Describe the work')).toHaveValue(/logo refresh/);
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.goto(`/requests/${id}/edit?step=review`);
    await expect(page.getByText('At least one mood board image or link')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit request' })).toBeDisabled();
    await page.goto(`/requests/${id}/edit?step=brief`);
    await page.getByLabel('Web address').fill('https://www.behance.net/gallery/1/Cafe-branding');
    await page.getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByTestId('moodboard-item')).toHaveCount(1);
    await page.goto(`/requests/${id}/edit?step=review`);
    await page.getByRole('button', { name: 'Submit request' }).click();
    await expect(page.getByText('your request has been sent to Red Cherry')).toBeVisible();
  });

  test('unsafe links and unsupported files are refused in the browser', async ({ page }) => {
    await signIn(page, MANAGER);
    const id = await startRequest(page, `Validation ${run}`);
    await page.getByText('Visual mood board', { exact: true }).click();
    await page.getByLabel('Web address').fill('javascript:alert(1)');
    await page.getByRole('button', { name: 'Add link' }).click();
    await expect(page.getByTestId('moodboard-item')).toHaveCount(0);
    await page.getByTestId('uploader-moodboard_image').setInputFiles(textFile(`logo-${run}.svg`, '<svg/>'));
    await expect(page.getByText('Please use JPG, PNG or WEBP images.')).toBeVisible();
    await page.goto(`/requests/${id}/edit?step=files`);
    await page.getByTestId('uploader-request_attachment').setInputFiles(textFile(`setup-${run}.exe`, 'MZ'));
    await expect(page.getByText('This file type is not accepted.')).toBeVisible();
  });

  test('admin: request list, creative brief & inspiration, enlarge, ask for information; client replies', async ({ browser }) => {
    const admin = await browser.newPage();
    await signIn(admin, ADMIN);
    await admin.goto('/admin/requests');
    await expect(admin.getByRole('link', { name: `Mood board brief ${run}` })).toBeVisible();
    await expect(admin.getByRole('link', { name: `Written brief ${run}` })).toBeVisible();
    await admin.getByRole('link', { name: `Mood board brief ${run}` }).click();
    await expect(admin.getByRole('heading', { name: 'Creative Brief & Inspiration' })).toBeVisible();
    await expect(admin.getByText('Mood board · 3 items')).toBeVisible();
    await expect(admin.getByText('The layout and white space')).toBeVisible();
    await admin.getByRole('button', { name: /Enlarge/ }).first().click();
    await expect(admin.getByRole('dialog')).toBeVisible();
    await admin.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    await admin.getByLabel('Question for the client').fill('Which store locations will this be used in?');
    await admin.getByRole('button', { name: 'Request more information' }).click();
    await expect(admin.getByText('Question sent')).toBeVisible();
    expect(await latestEmail(MANAGER, `question about “Mood board brief ${run}”`)).toContain(`Mood board brief ${run}`);

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(`/requests/${visualId}`);
    await expect(client.getByText('Red Cherry needs a little more information')).toBeVisible();
    await expect(client.getByText('Which store locations').first()).toBeVisible();
    await client.getByLabel('Your reply').fill('Ponsonby and Mt Eden');
    await client.getByRole('button', { name: 'Send to Red Cherry' }).click();
    await expect(client.getByText('your reply has been sent to Red Cherry')).toBeVisible();
    await expect(client.getByText('Red Cherry needs a little more information')).toHaveCount(0);

    await admin.reload();
    await expect(admin.getByText('Ponsonby and Mt Eden').first()).toBeVisible();
  });

  test('after submission the client can update the mood board; Red Cherry is told and sees what changed', async ({ browser }) => {
    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(`/requests/${visualId}`);
    await client.getByLabel('Web address').fill('https://www.pinterest.com/pin/new-direction/');
    await client.getByRole('button', { name: 'Add link' }).click();
    await client.getByLabel('What has changed? (optional)').fill('Added a calmer example');
    await client.getByRole('button', { name: 'Send changes to Red Cherry' }).click();
    await expect(client.getByText('Red Cherry has been told about your changes')).toBeVisible();
    expect(await latestEmail(ADMIN_EMAIL, `Inspiration updated: Mood board brief ${run}`)).toContain('Added a calmer example');

    const admin = await browser.newPage();
    await signIn(admin, ADMIN);
    await admin.goto(`/admin/requests/${visualId}`);
    await expect(admin.getByText('The client updated their mood board')).toBeVisible();
    await expect(admin.getByText('New since submission')).toBeVisible();
  });

  test('admin accepts the written request (once) and declines another; clients are told', async ({ browser }) => {
    const admin = await browser.newPage();
    await signIn(admin, ADMIN);
    await admin.goto(`/admin/requests/${writtenId}`);
    await admin.getByRole('button', { name: 'Accept job and create project' }).click();
    await expect(admin).toHaveURL(/\/admin\/projects\/[0-9a-f-]+/);
    expect(await latestEmail(MANAGER, `Your request has been accepted: Written brief ${run}`)).toContain(`Written brief ${run}`);
    await admin.goto(`/admin/requests/${writtenId}`);
    await expect(admin.getByRole('button', { name: 'Accept job and create project' })).toHaveCount(0);
    await expect(admin.getByRole('link', { name: 'Open project' })).toBeVisible();

    await admin.goto(`/admin/requests/${bothId}`);
    admin.once('dialog', (d) => d.accept());
    await admin.getByLabel('Explanation for the client (optional)').fill('This is outside the services we offer.');
    await admin.getByRole('button', { name: 'Decline job' }).click();
    await expect(admin.getByRole('heading', { name: 'Decision' })).toBeVisible();
    await expect(admin.getByText('This is outside the services we offer.').first()).toBeVisible();
    expect(await latestEmail(MANAGER, `Update on your request: Both brief ${run}`)).toContain('outside the services we offer');
    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(`/requests/${bothId}`);
    await expect(client.getByText('Declined').first()).toBeVisible();
  });

  test('other organisations cannot open the request, its images or files', async ({ page, request }) => {
    await signIn(page, 'jo@harbour-physio.test');
    expect((await page.goto(`/requests/${visualId}`))!.status()).toBe(404);
    expect((await page.goto(`/admin/requests/${visualId}`))!.status()).toBe(404);
    // Find an image id from the owner's side, then try it as Harbour Physio.
    const owner = await page.context().browser()!.newPage();
    await signIn(owner, MANAGER);
    await owner.goto(`/requests/${visualId}`);
    const src = await owner.getByTestId('moodboard-item').locator('img').first().getAttribute('src');
    expect((await page.request.get(src!, { maxRedirects: 0 })).status()).toBe(404);
    expect([307, 308]).toContain((await request.get(src!, { maxRedirects: 0 })).status());
  });
});
