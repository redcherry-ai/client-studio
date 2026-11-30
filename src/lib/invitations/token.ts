import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random, URL-safe invitation token (43 characters). */
export function generateInvitationToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 of the token as a PostgREST bytea literal. Only the hash is stored. */
export function hashInvitationToken(token: string): string {
  return '\\x' + createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Cheap shape check before any database call. */
export function looksLikeInvitationToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}
