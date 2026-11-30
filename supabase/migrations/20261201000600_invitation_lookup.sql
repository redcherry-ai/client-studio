-- =============================================================================
-- Migration 006: invitation lookup for the acceptance page (service role only)
-- Lets the server render "You have been invited to <Organisation>" and decide
-- between "create your password" and "sign in to accept", without ever
-- exposing token hashes through the Data API.
-- =============================================================================
create or replace function public.get_invitation_by_token(p_token text)
returns table (
  invitation_id uuid,
  email text,
  organisation_name text,
  role public.org_role,
  expires_at timestamptz,
  state text,
  account_exists boolean
)
language sql stable security definer
set search_path = ''
as $$
  select i.id,
         i.email::text,
         o.name,
         i.role,
         i.expires_at,
         case
           when i.revoked_at is not null then 'revoked'
           when i.accepted_at is not null then 'used'
           when i.expires_at <= now() then 'expired'
           when o.status <> 'active' then 'revoked'
           else 'open'
         end,
         exists (select 1 from auth.users u where lower(u.email) = lower(i.email::text))
    from private.invitation_tokens t
    join public.invitations i on i.id = t.invitation_id
    join public.organisations o on o.id = i.organisation_id
   where p_token is not null
     and char_length(p_token) >= 32
     and t.token_hash = sha256(convert_to(p_token, 'UTF8'));
$$;

revoke execute on function public.get_invitation_by_token(text) from public, anon, authenticated;
grant execute on function public.get_invitation_by_token(text) to service_role;
