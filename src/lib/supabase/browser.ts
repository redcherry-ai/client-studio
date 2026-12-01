'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from './database.types';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './public-env';

/**
 * Browser client acting as the signed-in user (publishable key + session
 * cookie). Used only for resumable uploads and upload-slot calls; every call is
 * subject to Row Level Security and the database functions' own checks.
 */
let client: ReturnType<typeof createBrowserClient<Database>> | undefined;
export function getBrowserClient() {
  client ??= createBrowserClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return client;
}
