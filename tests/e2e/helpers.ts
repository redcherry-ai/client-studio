import { expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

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

/** Run one pass of the real ClamAV scan worker (deterministic for tests). */
export function scanNow() {
  execSync('node --env-file=.env.local --experimental-strip-types workers/scan-worker.ts --once', { stdio: 'pipe' });
}

const FIXTURES = path.join('test-results', 'fixtures');
/** A real 1×1 PNG (valid magic bytes) under a chosen name. */
export function pngFile(name: string): string {
  mkdirSync(FIXTURES, { recursive: true });
  const p = path.join(FIXTURES, name);
  writeFileSync(p, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  return p;
}
export function textFile(name: string, content: string): string {
  mkdirSync(FIXTURES, { recursive: true });
  const p = path.join(FIXTURES, name);
  writeFileSync(p, content);
  return p;
}

/** Clear any email backlog left by the API test suite (what the scheduled worker does in production). */
export async function drainOutbox(baseURL = 'http://localhost:3000') {
  const { readFileSync } = await import('node:fs');
  const secret = /OUTBOX_DISPATCH_SECRET=(.*)/.exec(readFileSync('.env.local', 'utf8'))![1].trim();
  for (let i = 0; i < 40; i++) {
    const r = await fetch(`${baseURL}/api/outbox/dispatch`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } });
    const { claimed } = (await r.json()) as { claimed: number };
    if (!claimed) return;
  }
}
