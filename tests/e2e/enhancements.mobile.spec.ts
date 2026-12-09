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
  // Nothing may stick out past the right edge and be cut off, unless it sits in a deliberately scrollable strip (tables, menus).
  const clipped = await page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const inScroller = (e: Element) => {
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX;
        if ((o === 'auto' || o === 'scroll') && a.scrollWidth > a.clientWidth) return true;
      }
      return false;
    };
    return [...document.querySelectorAll('header *, main *')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1 && !inScroller(e); })
      .slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`);
  });
  expect(clipped, `${path} has boxes cut off at the right edge`).toEqual([]);
}

test('client pages added in v1.5 fit a phone screen', async ({ page }) => {
  await signIn(page, MANAGER);
  for (const path of ['/dashboard', '/brand', '/onboarding', '/requests', '/requests/new', '/projects']) await fits(page, path);
  // A proof page and its comparison view, when the demo has one with two versions.
  await page.goto('/projects');
  const projects = (await page.locator('a[href^="/projects/"]').evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))
    .filter((h) => /^\/projects\/[0-9a-f-]{36}$/.test(h)).slice(0, 8);
  for (const p of projects) {
    await fits(page, p);
    const proofs = [...new Set(await page.locator('a[href*="/proofs/"]').evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))].slice(0, 3);
    for (const q of proofs) await fits(page, q);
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
  const proofs = [...new Set(await page.locator('a[href*="/proofs/"]').evaluateAll((a) => a.map((x) => x.getAttribute('href')!)))].slice(0, 8);
  for (const q of proofs) await fits(page, q);   // includes the review-reminders card
  await page.goto('/admin/organisations');
  await fits(page, (await page.getByRole('link', { name: 'Tūī Coffee Roasters (Demo)' }).first().getAttribute('href'))!);
});
