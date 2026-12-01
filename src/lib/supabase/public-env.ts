// Public (browser-safe) Supabase settings. The publishable key only grants
// what Row Level Security allows for the signed-in user. Validated at import
// so a misconfigured deployment fails loudly instead of half-working.
import { z } from 'zod';

const parsed = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
      .string()
      .min(20)
      .refine((k) => !k.startsWith('sb_secret_'), 'A SECRET key was supplied as the public key — never do this'),
  })
  .safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });

if (!parsed.success) {
  throw new Error(`Invalid public Supabase configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
}

export const SUPABASE_URL = parsed.data.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_PUBLISHABLE_KEY = parsed.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
