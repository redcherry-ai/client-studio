import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { generateInvitationToken, hashInvitationToken, looksLikeInvitationToken } from './token';

describe('invitation tokens', () => {
  it('are 256-bit, URL-safe and unique', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateInvitationToken));
    expect(tokens.size).toBe(1000);
    for (const t of tokens) expect(looksLikeInvitationToken(t)).toBe(true);
    expect(Buffer.from([...tokens][0], 'base64url')).toHaveLength(32);
  });

  it('hash matches the database sha256(convert_to(token, UTF8))', () => {
    const t = generateInvitationToken();
    expect(hashInvitationToken(t)).toBe('\\x' + createHash('sha256').update(t).digest('hex'));
  });

  it('rejects malformed tokens', () => {
    for (const bad of ['', 'abc', 'x'.repeat(42), 'x'.repeat(44), '../../etc/passwd'.padEnd(43, 'a'), null, 42]) {
      expect(looksLikeInvitationToken(bad)).toBe(false);
    }
  });
});
