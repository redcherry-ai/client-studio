import { describe, expect, it } from 'vitest';
import { acceptNewAccountInput, email, password, safeNextPath, slugify } from './validation';

describe('safeNextPath (open-redirect protection)', () => {
  it.each([
    ['/admin', '/admin'],
    ['/dashboard?x=1', '/dashboard?x=1'],
    ['https://evil.example', '/dashboard'],
    ['//evil.example', '/dashboard'],
    ['/\\evil.example', '/dashboard'],
    ['javascript:alert(1)', '/dashboard'],
    ['/ok\r\nSet-Cookie: x', '/dashboard'],
    [undefined, '/dashboard'],
  ])('%s -> %s', (input, expected) => expect(safeNextPath(input)).toBe(expected));
});

describe('password policy', () => {
  it('requires 12+ characters with letters and numbers', () => {
    expect(password.safeParse('short1').success).toBe(false);
    expect(password.safeParse('alllettersonly').success).toBe(false);
    expect(password.safeParse('123456789012').success).toBe(false);
    expect(password.safeParse('cherry-blossom-42').success).toBe(true);
  });
  it('requires matching confirmation', () => {
    expect(acceptNewAccountInput.safeParse({ fullName: 'Ana', password: 'cherry-blossom-42', confirmPassword: 'nope' }).success).toBe(false);
  });
});

describe('email + slug normalisation', () => {
  it('lower-cases and trims email', () => expect(email.parse('  Jo@Example.COM ')).toBe('jo@example.com'));
  it('rejects junk', () => expect(email.safeParse('not-an-email').success).toBe(false));
  it('slugifies organisation names', () => expect(slugify('Kōwhai Café & Co.')).toBe('kowhai-cafe-co'));
});
