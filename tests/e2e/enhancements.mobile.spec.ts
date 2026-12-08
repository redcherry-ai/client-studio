import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

/* E5 — phone-size usability for every v1.5 page, for a client and for Red Cherry.
   Each page must load, show its heading and fit the screen without sideways scrolling.
   Uses the demo data only. */
const ADMIN = 'studio-admin@redcherry.test';
const MANAGER = 'mere@tui-coffee.test';

async function fits(page: Page, path: string) {
  const res = await page.goto(path);
  expect(res?.status(), `${path} status`).toBeLessThan(400);
  await expect(page.locator('h1').first(), `${path} heading`).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
}

test('client pages added in v1.5 fit a phone screen', async ({ page }) => {
  await signIn(page, MANAGER);
  for (const path of ['/dashboard', '/brand', '/onboarding', '/requests', '/requests/new', '/projects']) await fits(page, path);
  // A proof page and its comparison view, when the demo has one with two versions.
  await page.goto('/projects');
  const first = page.locator('a[href^="/projects/"]').first();
  if (await first.count()) {
    await fits(page, (await first.getAttribute('href'))!);
    const proof = page.locator('a[href*="/proofs/"]').first();
    if (await proof.count()) await fits(page, (await proof.getAttribute('href'))!);
  }
});

test('Red Cherry pages added in v1.5 fit a phone screen and the menu folds away', async ({ page }) => {
  await signIn(page, ADMIN);
  const menu = page.getByTestId('admin-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Action Centre' })).toBeHidden();      // folded by default
  await menu.locator('summary').click();
  await expect(menu.getByRole('link', { name: 'Action Centre' })).toBeVisible();
  for (const path of ['/admin', '/admin/actions', '/admin/storage', '/admin/onboarding', '/admin/templates', '/admin/checklists',
    '/admin/organisations', '/admin/proofs', '/admin/feedback', '/admin/requests', '/admin/projects', '/admin/notifications']) {
    await fits(page, path);
  }
  await page.goto('/admin/proofs');
  const proof = page.locator('a[href*="/proofs/"]').first();
  if (await proof.count()) await fits(page, (await proof.getAttribute('href'))!);   // includes the review-reminders card
  await page.goto('/admin/organisations');
  await fits(page, (await page.getByRole('link', { name: 'Tūī Coffee Roasters (Demo)' }).first().getAttribute('href'))!);
});
