import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Assurance level for the current session, validated with the Auth server
 * (passing the access token makes the library verify it rather than trusting
 * cookie contents). Returns null when signed out.
 */
export async function getAssurance(supabase: SupabaseClient) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return null;
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(token);
  return data ?? null;
}

export function needsMfaStepUp(aal: { currentLevel: string | null; nextLevel: string | null } | null) {
  return !!aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2';
}
