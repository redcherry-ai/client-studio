import { z } from 'zod';

export const email = z.string().trim().toLowerCase().pipe(z.email({ error: 'Enter a valid email address' })).pipe(z.string().max(254));

/** Matches Supabase Auth config: min 12 chars, letters and digits. */
export const password = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use at most 128 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/[0-9]/, 'Include at least one number');

export const orgRole = z.enum(['client_manager', 'client_contributor']);
export const uuid = z.uuid();

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export const organisationInput = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(200),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens').max(60),
});

export const inviteInput = z.object({
  organisationId: uuid,
  email,
  role: orgRole,
});

export const acceptNewAccountInput = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your name').max(200),
    password,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });

/** First error message per field, for form display. */
export function fieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const k = String(i.path[0] ?? '');
    if (!(k in out)) out[k] = i.message;
  }
  return out;
}

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNextPath(next: unknown, fallback = '/dashboard'): string {
  if (typeof next !== 'string') return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (/[\r\n]/.test(next)) return fallback;
  return next;
}
