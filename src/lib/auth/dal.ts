import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAssurance, needsMfaStepUp } from './mfa';

export type OrgRole = 'client_manager' | 'client_contributor';

export type Membership = {
  id: string;
  role: OrgRole;
  organisation: { id: string; name: string; status: string };
};

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string | null;
  isAdmin: boolean;
  memberships: Membership[];
};

/**
 * Data Access Layer: the single place that turns the session cookie into a
 * verified identity. getClaims() validates the JWT; profile and memberships
 * are then read AS THE USER (RLS applies). Memoised per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) return null;

  // Users who enrolled MFA must have completed it for this session.
  if (needsMfaStepUp(await getAssurance(supabase))) redirect('/login/mfa');

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, email, full_name, is_admin, status')
    .eq('id', sub)
    .maybeSingle();
  if (!profile || profile.status !== 'active') return null;

  const { data: memberships } = await supabase
    .from('organisation_memberships')
    .select('id, role, organisation:organisations!inner(id, name, status)')
    .eq('user_id', sub)
    .eq('status', 'active');

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    isAdmin: profile.is_admin,
    memberships: (memberships ?? []).filter((m) => m.organisation.status === 'active') as Membership[],
  };
});

/** Use at the top of every protected page AND every server action. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  return user;
}

/** Red Cherry administrators only. Non-admins get a 404 (no route disclosure). */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isAdmin) notFound();
  return user;
}
