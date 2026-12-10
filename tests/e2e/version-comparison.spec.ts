import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tinyPdf } from '../pdf-fixture';
import { latestEmail, pngFile, scanNow, signIn, textFile } from './helpers';

/* Enhancement E3d — compare versions, "what changed" summaries, private PDF page
   previews, download fallback for other formats. Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const TITLE = `Menu board ${run}`;

function pdfFile(name: string, pages: number) {
  const dir = path.join('test-results', 'fixtures');
  mkdirSync(dir, { recursive: true });
  const p = path.join(dir, name);
  writeFileSync(p, tinyPdf(pages));
  return p;
}

const imagesLoaded = (page: Page, sel: string) =>
  page.locator(sel).evaluateAll((imgs) => Promise.all((imgs as HTMLImageElement[]).map((i) => (i.complete ? i.naturalWidth : new Promise<number>((r) => { i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); })))));

test.describe.serial('version comparison', () => {
  let adminProof = '';
  let reviewUrl = '';
  let v1PdfId = '';

  test('Red Cherry publishes two versions with a "what changed" summary and compares the draft first', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, ADMIN);
    await page.goto('/admin/projects/new');
    await page.getByLabel('Client organisation').selectOption({ label: 'Tūī Coffee Roasters (Demo)' });
    await page.getByLabel('Project title').fill(TITLE);
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\?created=1/);
    await page.getByTestId('new-proof-form').getByLabel('Title').fill('Menu board');
    await page.getByTestId('new-proof-form').getByRole('button', { name: 'Create proof' }).click();
    await expect(page).toHaveURL(/\/proofs\/[0-9a-f-]+$/);
    adminProof = page.url();

    await page.getByRole('button', { name: 'Start version 1' }).click();
    await expect(page.getByLabel(/What changed since/)).toHaveCount(0); // nothing to compare with yet
    await page.getByTestId('uploader-proof').setInputFiles(pdfFile(`menu-v1-${run}.pdf`, 2));
    await expect(page.getByTestId('draft-file')).toHaveCount(1, { timeout: 15_000 });
    scanNow();
    await page.reload();
    await page.getByRole('button', { name: 'Publish version 1 for client review' }).click();
    await expect(page.getByText('Version 1 published.')).toBeVisible();

    await page.getByRole('button', { name: 'Start version 2' }).click();
    await page.getByLabel('What changed since version 1').fill('Prices updated and the logo is larger.');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText('Draft saved')).toBeVisible();
    await page.getByTestId('uploader-proof').setInputFiles([pdfFile(`menu-v2-${run}.pdf`, 1), pngFile(`menu-mock-${run}.png`), textFile(`menu-copy-${run}.docx`, 'not really a document')]);
    await expect(page.getByTestId('draft-file')).toHaveCount(3, { timeout: 20_000 });
    scanNow();
    await page.reload();

    await page.getByRole('link', { name: 'Compare this draft with version 1 →' }).click();
    await expect(page.getByTestId('compare-col-1')).toContainText('Draft — not visible to the client');
    await expect(page.getByTestId('compare-col-1').getByTestId('compare-summary')).toContainText('Prices updated and the logo is larger.');
    await expect(page.getByTestId('compare-col-0').getByTestId('pdf-page')).toHaveCount(2);

    await page.goto(adminProof);
    await page.getByRole('button', { name: 'Publish version 2 for client review' }).click();
    await expect(page.getByText('Version 2 published.')).toBeVisible();
    // Quick-reference thumbnails of what the client now sees: the PDF's one page and the PNG.
    await expect(page.getByTestId('admin-current-preview').getByTestId('pdf-thumb')).toHaveCount(2);
    reviewUrl = /https?:\/\/\S+\/projects\/[0-9a-f-]+\/proofs\/[0-9a-f-]+/.exec(await latestEmail(MANAGER, `Menu board (${TITLE})`))![0];
  });

  test('the client compares versions side by side, with private page previews and download fallback', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto(reviewUrl);
    await expect(page.locator('#current').getByTestId('change-summary')).toContainText('Prices updated and the logo is larger.');
    await expect(page.getByTestId('client-current-preview').getByTestId('pdf-thumb')).toHaveCount(2); // version 2: the PDF page and the PNG
    await page.getByRole('link', { name: 'Compare versions side by side →' }).click();
    await expect(page).toHaveURL(/\/compare$/);
    const [a, b] = [page.getByTestId('compare-col-0'), page.getByTestId('compare-col-1')];
    await expect(a).toContainText('Version 1');
    await expect(a).toContainText('Superseded');
    await expect(a.getByTestId('compare-summary')).toContainText('First version.');
    await expect(b).toContainText('Version 2');
    await expect(b.getByTestId('compare-summary')).toContainText('Prices updated and the logo is larger.');

    await expect(a.getByTestId('pdf-page')).toHaveCount(2);
    expect((await imagesLoaded(page, '[data-testid="compare-col-0"] [data-testid="pdf-page"]')).every((w) => w > 0)).toBe(true);
    await expect(b.getByTestId('pdf-page')).toHaveCount(1);
    expect((await imagesLoaded(page, '[data-testid="compare-col-1"] img')).every((w) => w > 0)).toBe(true);
    const docx = b.getByTestId('compare-file').filter({ hasText: `menu-copy-${run}.docx` });
    await expect(docx.getByTestId('no-preview')).toBeVisible();
    await expect(docx.getByRole('link', { name: 'Download' })).toBeVisible();
    v1PdfId = /\/api\/files\/([0-9a-f-]+)\/preview/.exec((await a.getByTestId('pdf-page').first().getAttribute('src'))!)![1];

    // Any PDF icon opens the portal's page preview (images, never the PDF itself) in a new tab.
    const [viewer] = await Promise.all([page.context().waitForEvent('page'), a.getByTestId('file-preview-link').first().click()]);
    await expect(viewer).toHaveURL(new RegExp(`/files/${v1PdfId}/view$`));
    await expect(viewer.getByTestId('preview-page')).toHaveCount(2);
    expect((await imagesLoaded(viewer, '[data-testid="preview-page"]')).every((w) => w > 0)).toBe(true);
    await viewer.close();

    // Choosing versions explicitly works too.
    await page.getByLabel('Compare').selectOption({ label: 'Version 2 (current)' });
    await page.getByLabel('with').selectOption({ label: 'Version 1' });
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByTestId('compare-col-0')).toContainText('Version 1'); // always older on the left

    // On a phone: one version at a time, with a switch, and no sideways scrolling.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('compare-col-0')).toBeHidden();
    await expect(page.getByTestId('compare-col-1')).toBeVisible();
    await page.getByRole('tab', { name: 'Version 1' }).click();
    await expect(page.getByTestId('compare-col-0')).toBeVisible();
    await expect(page.getByTestId('compare-col-1')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test('another organisation cannot open the comparison or the page previews', async ({ page }) => {
    await signIn(page, OTHER_ORG);
    const compare = await page.goto(`${reviewUrl}/compare`);
    expect(compare?.status()).toBe(404);
    const img = await page.request.get(`/api/files/${v1PdfId}/preview?page=1`, { maxRedirects: 0 });
    expect(img.status()).toBe(404);
    const viewer = await page.goto(`/files/${v1PdfId}/view`);
    expect(viewer?.status()).toBe(404);
  });
});
