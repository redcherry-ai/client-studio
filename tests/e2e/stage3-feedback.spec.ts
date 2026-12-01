import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, pngFile, scanNow, signIn, textFile } from './helpers';

/* Stage 3 — Milestone 3: clients review proofs and give feedback (artwork and
   website previews). Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Spring promo ${run}`;

async function publishArtwork(page: Page, n: number, file: string) {
  await page.getByRole('button', { name: `Start version ${n}` }).click();
  await page.getByTestId('uploader-proof').setInputFiles(textFile(file, `%PDF-1.4 ${file}`));
  await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
  scanNow();
  await page.reload();
  await page.getByRole('button', { name: `Publish version ${n} for client review` }).click();
  await expect(page.getByText(`Version ${n} published.`)).toBeVisible();
}

const linkIn = (mail: string) => /https?:\/\/\S+\/projects\/[0-9a-f-]+\/proofs\/[0-9a-f-]+/.exec(mail)![0];

test.describe.serial('client review and feedback', () => {
  let projectUrl = '';
  let proofUrl = '';
  let reviewUrl = '';

  test('setup: Red Cherry publishes an artwork proof', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    projectUrl = page.url().split('?')[0];
    await page.getByTestId('new-proof-form').getByLabel('Title').fill('Poster');
    await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    proofUrl = page.url();
    await publishArtwork(page, 1, `poster-${run}.pdf`);
    reviewUrl = linkIn(await latestEmail(MANAGER, `Your Red Cherry artwork is ready for review — Poster (${TITLE})`));
  });

  test('the client opens the email link, downloads the proof and requests changes with an annotated PDF', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto(reviewUrl);
    await expect(page.getByRole('heading', { name: 'Poster' })).toBeVisible();
    await expect(page.getByText('Awaiting client review').first()).toBeVisible();
    const href = await page.locator('#current').getByRole('link', { name: 'Download' }).getAttribute('href');
    expect((await page.request.get(href!, { maxRedirects: 0 })).status()).toBe(303);

    await page.getByLabel('Your feedback').fill('Please swap the photo and make the date larger.');
    await page.getByTestId('uploader-annotated-pdf').setInputFiles(textFile(`poster-markup-${run}.pdf`, '%PDF-1.4 annotated'));
    await expect(page.getByTestId('feedback-attachment')).toContainText(`poster-markup-${run}.pdf`, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Send change request on version 1' }).click();
    await expect(page.getByText('your change request has been sent')).toBeVisible();
    await expect(page.getByText('Changes requested').first()).toBeVisible();
    const fb = page.getByTestId('feedback').first();
    await expect(fb).toContainText('Please swap the photo');
    await expect(fb).toContainText(`poster-markup-${run}.pdf`);
    await expect(fb).toContainText('Version 1');

    const mail = await latestEmail(ADMIN, `Changes requested — ${TITLE}: Poster v1`);
    expect(mail).toContain('Annotated files attached: yes (1)');
    expect(mail).not.toContain('swap the photo'); // the feedback text stays in the portal

    await fb.getByRole('button', { name: 'Add to this feedback' }).click();
    await fb.getByLabel('Addition').fill('Also use the new logo.');
    await fb.getByRole('button', { name: 'Add' }).click();
    await expect(fb).toContainText('Also use the new logo.');
  });

  test('Red Cherry sees the feedback with the annotated PDF; other organisations cannot open the review or the file', async ({ page, browser }) => {
    scanNow();
    await signIn(page, ADMIN);
    await page.goto(proofUrl);
    const fb = page.locator('#feedback').getByTestId('feedback').first();
    await expect(fb).toContainText('Please swap the photo');
    await expect(fb).toContainText('Also use the new logo.');
    const href = await fb.getByRole('link', { name: 'Download' }).getAttribute('href');
    expect((await page.request.get(href!, { maxRedirects: 0 })).status()).toBe(303);

    const other = await browser.newPage();
    await signIn(other, OTHER_ORG);
    expect((await other.goto(reviewUrl))!.status()).toBe(404);
    expect((await other.request.get(href!, { maxRedirects: 0 })).status()).toBe(404);
  });

  test('a new version closes feedback on the old one; the client reviews version 2', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(proofUrl);
    await publishArtwork(page, 2, `poster-v2-${run}.pdf`);

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(reviewUrl);
    await expect(client.getByText('Superseded by a newer version')).toBeVisible();
    await expect(client.getByRole('button', { name: 'Send change request on version 2' })).toBeVisible();
    await client.getByLabel('Just a comment').check();
    await client.getByLabel('Your feedback').fill('Much better, checking with the team.');
    await client.getByRole('button', { name: 'Send comment on version 2' }).click();
    await expect(client.getByText('your comment has been sent')).toBeVisible();
    await expect(client.getByText('Awaiting client review').first()).toBeVisible(); // a comment changes no status
  });

  test('website preview: the client opens the preview, reveals the login and leaves page-by-page feedback with a screenshot', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto(projectUrl);
    await page.getByText('New artwork proof or website preview').click();
    const form = page.getByTestId('new-proof-form');
    await form.getByLabel('What are you sending for review?').selectOption('website_preview');
    await form.getByLabel('Title').fill('Website');
    await form.getByLabel('Staging site').fill('https://tui-preview.example.co.nz');
    await form.getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    await page.getByRole('button', { name: 'Start version 1' }).click();
    await page.getByLabel('Preview URL').fill('https://tui-preview.example.co.nz/');
    await page.getByLabel('Deployment / release reference').fill(`dpl_${run}`);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    await page.getByLabel('Page name').fill('Menu');
    await page.getByLabel('Path').fill('/menu');
    await page.getByRole('button', { name: 'Add page' }).click();
    await expect(page.getByTestId('website-page')).toContainText('/menu');
    await page.getByLabel('Username').fill('tui');
    await page.getByLabel('Password').fill('Pohutukawa-42');
    await page.getByRole('button', { name: 'Save staging login' }).click();
    await expect(page.getByText('Staging login saved')).toBeVisible();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();
    const siteAdminUrl = page.url().split('?')[0];
    const url = linkIn(await latestEmail(MANAGER, `Your Red Cherry website preview is ready for review — Website (${TITLE})`));

    const client = await browser.newPage();
    await signIn(client, MANAGER);
    await client.goto(url);
    const open = client.getByRole('link', { name: 'Open the website preview ↗' });
    await expect(open).toHaveAttribute('href', 'https://tui-preview.example.co.nz/');
    await expect(open).toHaveAttribute('target', '_blank');
    await expect(client.getByText('Pohutukawa-42')).toHaveCount(0);
    await client.getByRole('button', { name: 'Show the preview login' }).click();
    await expect(client.getByTestId('staging-login')).toContainText('Pohutukawa-42');

    const items = client.getByTestId('feedback-item');
    await items.nth(0).getByLabel('What should change?').fill('Prices are cut off on mobile.');
    await client.getByTestId('uploader-item-1').setInputFiles(pngFile(`menu-mobile-${run}.png`));
    await expect(items.nth(0).getByTestId('feedback-attachment')).toHaveCount(1, { timeout: 15_000 });
    await client.getByRole('button', { name: 'Add another page item' }).click();
    await items.nth(1).getByLabel('Which page?').selectOption('url');
    await items.nth(1).getByLabel('Page link').fill('https://tui-preview.example.co.nz/contact');
    await items.nth(1).getByLabel('What should change?').fill('The phone number is wrong.');
    await client.getByRole('button', { name: 'Send change request on version 1' }).click();
    await expect(client.getByText('your change request has been sent')).toBeVisible();
    const fb = client.getByTestId('feedback').first();
    await expect(fb.getByTestId('feedback-item-view')).toHaveCount(2);
    await expect(fb).toContainText('Menu (/menu)');
    await expect(fb).toContainText('https://tui-preview.example.co.nz/contact');
    await expect(fb).toContainText(`menu-mobile-${run}.png`);
    expect(await latestEmail(ADMIN, `Changes requested — ${TITLE}: Website v1`)).toContain('page items: 2');

    await page.goto(siteAdminUrl);
    await expect(page.locator('#feedback').getByTestId('feedback-item-view')).toHaveCount(2);
  });
});
