import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { serverEnv } from '@/lib/env';
import type { Database } from './database.types';

/**
 * PRIVILEGED client using the Supabase secret key. It bypasses Row Level
 * Security, so it must only be used for the narrow operations that cannot be
 * done as the user:
 *   - Auth admin API (create invited accounts, ban/unban deactivated users)
 *   - invitation token lookup / minting
 *   - the notification outbox worker
 *   - issuing signed download URLs AFTER an RLS-checked authorisation query
 * Callers must perform their own authorisation first. Never import this from
 * client components ('server-only' enforces that at build time).
 */
export function createAdminClient() {
  const env = serverEnv();
  return createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
