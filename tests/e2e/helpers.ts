import { expect, type Page } from '@playwright/test';

export const MAILPIT = 'http://127.0.0.1:54324';
export const DEMO_PASSWORD = 'RedCherryDemo2026';

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Polls the local Mailpit inbox for the newest message to `to` and returns its text body. */
export async function latestEmail(to: string, subjectIncludes: string, timeoutMs = 30_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const json = (await res.json()) as { messages: Array<{ ID: string; Subject: string }> };
    const msg = json.messages?.find((m) => m.Subject.includes(subjectIncludes));
    if (msg) {
      const full = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as { Text: string };
      return full.Text;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No email to ${to} containing "${subjectIncludes}"`);
}
