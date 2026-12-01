import 'server-only';
import { z } from 'zod';

/**
 * Server-side environment, validated once. Privileged values (secret key,
 * SMTP/Resend credentials, dispatch secret) are only ever read here and are
 * never exposed with a NEXT_PUBLIC_ prefix.
 */
const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  APP_URL: z.url(),
  EMAIL_TRANSPORT: z.enum(['smtp', 'resend', 'log']).default('log'),
  EMAIL_FROM: z.string().min(3),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  RESEND_API_KEY: z.string().optional(),
  OUTBOX_DISPATCH_SECRET: z.string().min(16),
  NEXT_PUBLIC_MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(50),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;
export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid server environment: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    }
    if (parsed.data.EMAIL_TRANSPORT === 'resend' && !parsed.data.RESEND_API_KEY) {
      throw new Error('RESEND_API_KEY is required when EMAIL_TRANSPORT=resend');
    }
    cached = parsed.data;
  }
  return cached;
}
