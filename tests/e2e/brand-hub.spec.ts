import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { latestEmail, pngFile, scanNow, signIn } from './helpers';

/* Enhancement E2a — Brand Hub: clients add brand assets, Red Cherry checks
   them, assets are reused in job requests, replacements keep history.
   Fictional data only. */
const run = randomBytes(3).toString('hex');
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';
const CONTRIBUTOR = 'sam@tui-coffee.test';
const OTHER_ORG = 'jo@harbour-physio.test';
const LOGO = `Tūī wordmark ${run}`;

test.describe.serial('Brand Hub', () => {
  let requestEditUrl = '';

  test('a client manager adds a colour and a logo; the logo awaits Red Cherry’s check', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.getByRole('link', { name: 'Brand Hub' }).click();
    await expect(page).toHaveURL(/\/brand/);
    await page.waitForLoadState('networkidle');

    await page.locator('#colours').getByText('Add a colour').click();
    const cf = page.getByTestId('add-colour-form');
    await cf.getByLabel('Colour name').fill(`Kōwhai yellow ${run}`);
    await cf.getByLabel('HEX').fill('f2b705');
    await cf.getByLabel('Pantone (optional)').fill('PMS 7409 C');
    await cf.getByRole('button', { name: 'Add colour' }).click();
    const colour = page.getByTestId('brand-colour').filter({ hasText: `Kōwhai yellow ${run}` });
    await expect(colour).toContainText('#F2B705');
    await expect(colour).toContainText('PMS 7409 C');
    await expect(colour.getByRole('button', { name: /Copy HEX/ })).toBeVisible();

    await page.locator('#logos').getByText('Add to logo library').click();
    const af = page.locator('#logos').getByTestId('add-asset-form');
    await af.getByLabel('Name').fill(LOGO);
    await af.getByLabel('Variation (optional)').fill('Primary');
    await page.locator('#logos').getByTestId('uploader-brand').setInputFiles(pngFile(`wordmark-${run}.png`));
    const card = page.getByTestId('brand-asset').filter({ hasText: LOGO });
    await expect(card).toContainText('Awaiting Red Cherry check', { timeout: 15_000 });
    expect(await latestEmail(ADMIN, `New Brand Hub asset to check: ${LOGO}`)).toContain('awaiting Red Cherry check');
  });

  test('Red Cherry approves it; contributors can view but not add; other clients see none of it', async ({ page, browser }) => {
    scanNow();
    await signIn(page, ADMIN);
    await page.goto('/admin/organisations');
    await page.getByRole('link', { name: 'Tūī Coffee Roasters (Demo)' }).first().click();
    await page.getByRole('link', { name: 'Brand Hub' }).click();
    const card = page.getByTestId('brand-asset').filter({ hasText: LOGO });
    await card.getByRole('button', { name: 'Approve asset' }).click();
    await expect(card).toContainText('Approved');

    const sam = await browser.newPage();
    await signIn(sam, CONTRIBUTOR);
    await sam.goto('/brand');
    await expect(sam.getByTestId('brand-asset').filter({ hasText: LOGO })).toContainText('Approved');
    await expect(sam.getByText('Add to logo library')).toHaveCount(0);
    await expect(sam.getByText('Add a colour')).toHaveCount(0);
    const href = await sam.getByTestId('brand-asset').filter({ hasText: LOGO }).getByRole('link', { name: 'Download' }).getAttribute('href');
    expect((await sam.request.get(href!, { maxRedirects: 0 })).status()).toBe(303);

    const jo = await browser.newPage();
    await signIn(jo, OTHER_ORG);
    await jo.goto('/brand');
    await expect(jo.getByText(LOGO)).toHaveCount(0);
    expect((await jo.request.get(href!, { maxRedirects: 0 })).status()).toBe(404);
  });

  test('the logo is reused in a job request without uploading it again', async ({ page }) => {
    await signIn(page, MANAGER);
    await page.goto('/requests/new');
    await page.getByLabel('Project name *').fill(`Winter promo ${run}`);
    await page.getByLabel('Type of design work *').selectOption({ label: 'Print Design' });
    await page.getByLabel(/What do you need us to deliver/).fill('A5 flyer');
    await page.getByLabel(/How will the artwork be used/).fill('Counter display');
    await page.getByRole('button', { name: 'Save draft and continue' }).click();
    await expect(page).toHaveURL(/\/requests\/[0-9a-f-]+\/edit/);
    requestEditUrl = page.url().split('?')[0];
    await page.goto(`${requestEditUrl}?step=files`);
    await page.waitForLoadState('networkidle');
    const picker = page.getByTestId('brand-picker');
    await picker.getByLabel('Use an asset from your Brand Hub').selectOption({ label: `Logo library · ${LOGO} (v1)` });
    await picker.getByRole('button', { name: 'Attach asset' }).click();
    await expect(picker.getByTestId('brand-reference')).toContainText(`${LOGO} (v1)`);
  });

  test('replacing the logo adds version 2; the request keeps version 1', async ({ page, browser }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/organisations');
    await page.getByRole('link', { name: 'Tūī Coffee Roasters (Demo)' }).first().click();
    await page.getByRole('link', { name: 'Brand Hub' }).click();
    await page.waitForLoadState('networkidle');
    const card = page.getByTestId('brand-asset').filter({ hasText: LOGO });
    await card.getByRole('button', { name: 'Replace file' }).click();
    await card.getByLabel('What changed? (optional)').fill('Thicker strokes');
    await card.locator('input[type=file]').setInputFiles(pngFile(`wordmark-v2-${run}.png`));
    await expect(card).toContainText('v2', { timeout: 15_000 });
    await expect(card.getByText('Earlier versions (1)')).toBeVisible();

    const mere = await browser.newPage();
    await signIn(mere, MANAGER);
    await mere.goto(`${requestEditUrl}?step=review`);
    const refs = mere.getByTestId('brand-references');
    await expect(refs).toContainText('version 1');
    await expect(refs).toContainText('a newer version is in the Brand Hub');
  });
});
