-- =============================================================================
-- Migration 003: authorisation helpers, integrity guards, audit, workflows
--
-- All SECURITY DEFINER functions:
--   * pin search_path = '' and schema-qualify every reference;
--   * derive identity ONLY from auth.uid() / auth.jwt(), never from arguments;
--   * are granted to the narrowest role that needs them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Identity / session helpers (used by RLS policies)
-- ---------------------------------------------------------------------------

-- True when the caller is a signed-in, active user whose session meets the MFA
-- assurance level they opted into: once a user has a verified MFA factor,
-- every data access requires an aal2 session.
create or replace function private.session_ok()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'active'
    )
    and (
      not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      )
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    );
$$;

create or replace function private.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.session_ok()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin);
$$;

-- Caller's active role in an organisation (NULL when none).
create or replace function private.org_role(p_org uuid)
returns public.org_role
language sql stable security definer
set search_path = ''
as $$
  select m.role
  from public.organisation_memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = p_org
    and m.user_id = auth.uid()
    and m.status = 'active'
    and o.status = 'active'
    and private.session_ok();
$$;

create or replace function private.is_org_member(p_org uuid)
returns boolean
language sql stable
set search_path = ''
as $$ select private.org_role(p_org) is not null; $$;

create or replace function private.is_org_manager(p_org uuid)
returns boolean
language sql stable
set search_path = ''
as $$ select private.org_role(p_org) = 'client_manager'; $$;

-- Project visibility: admins see all; client managers see every project of
-- their organisation; client contributors only projects they are assigned to.
create or replace function private.can_access_project(p_project uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or (
    private.session_ok() and exists (
      select 1
      from public.projects p
      join public.organisation_memberships m
        on m.organisation_id = p.organisation_id
       and m.user_id = auth.uid()
       and m.status = 'active'
      join public.organisations o on o.id = p.organisation_id and o.status = 'active'
      where p.id = p_project
        and (
          m.role = 'client_manager'
          or exists (
            select 1 from public.project_memberships pm
            where pm.project_id = p.id and pm.user_id = auth.uid()
          )
        )
    )
  );
$$;

-- Returns the id of the user's currently valid approval permission for a
-- project (project-specific grant preferred over organisation-wide), or NULL.
create or replace function private.active_approval_permission(p_project uuid, p_user uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select ap.id
  from public.projects p
  join public.artwork_approval_permissions ap
    on ap.organisation_id = p.organisation_id
   and ap.user_id = p_user
   and ap.revoked_at is null
   and (ap.project_id is null or ap.project_id = p.id)
  join public.organisation_memberships m
    on m.organisation_id = p.organisation_id and m.user_id = p_user and m.status = 'active'
  join public.profiles pr on pr.id = p_user and pr.status = 'active'
  join public.organisations o on o.id = p.organisation_id and o.status = 'active'
  where p.id = p_project
  order by (ap.project_id is null), ap.granted_at
  limit 1;
$$;

-- Do users share an active organisation? (used to show co-member names)
create or replace function private.shares_org_with(p_user uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.session_ok() and exists (
    select 1
    from public.organisation_memberships mine
    join public.organisation_memberships theirs
      on theirs.organisation_id = mine.organisation_id and theirs.user_id = p_user
    where mine.user_id = auth.uid() and mine.status = 'active'
  );
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on function
  private.session_ok(), private.is_admin(), private.org_role(uuid), private.is_org_member(uuid),
  private.is_org_manager(uuid), private.can_access_project(uuid), private.shares_org_with(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Audit trail
-- ---------------------------------------------------------------------------
create or replace function private.log_activity(
  p_event_type text,
  p_entity_type text,
  p_entity_id text,
  p_organisation_id uuid default null,
  p_project_id uuid default null,
  p_metadata jsonb default '{}'::jsonb,
  p_client_visible boolean default false
) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.activity_events
    (organisation_id, project_id, actor_id, event_type, entity_type, entity_id, metadata, client_visible)
  values
    (p_organisation_id, p_project_id, auth.uid(), p_event_type, p_entity_type, p_entity_id,
     coalesce(p_metadata, '{}'::jsonb), p_client_visible);
$$;

-- Generic row audit trigger. (Audited tables hold no secrets.)
create or replace function private.audit_row()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changed jsonb := '{}'::jsonb;
  k text;
  v_org uuid;
  v_project uuid;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at') and (v_new -> k) is distinct from (v_old -> k) then
        v_changed := v_changed || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
      end if;
    end loop;
    if v_changed = '{}'::jsonb then
      return null;
    end if;
  end if;

  v_org := case when tg_table_name = 'organisations' then (v_row ->> 'id')::uuid
                else (v_row ->> 'organisation_id')::uuid end;
  v_project := case when tg_table_name = 'projects' then (v_row ->> 'id')::uuid
                    else (v_row ->> 'project_id')::uuid end;

  insert into public.activity_events
    (organisation_id, project_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (
    v_org,
    case when tg_op = 'DELETE' and tg_table_name = 'projects' then null else v_project end,
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'project_id'),
    case tg_op when 'UPDATE' then jsonb_build_object('changes', v_changed)
               when 'INSERT' then jsonb_build_object('row', v_new)
               else jsonb_build_object('row', v_old) end
  );
  return null;
end;
$$;

create trigger audit after insert or update or delete on public.organisations for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.organisation_memberships for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.invitations for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.artwork_approval_permissions for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.project_memberships for each row execute function private.audit_row();
create trigger audit after insert or update on public.projects for each row execute function private.audit_row();
create trigger audit after insert or update on public.artwork_versions for each row execute function private.audit_row();
create trigger audit after update of status, is_admin on public.profiles for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- 3. Profiles: creation from auth.users and privilege guards
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

create or replace function private.handle_auth_user_email_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_auth_user_email_change();

-- Guard rails for changes made through the Data API (`authenticated` role).
create or replace function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new; -- service role / migrations / SECURITY DEFINER functions
  end if;
  if new.id <> old.id or new.email is distinct from old.email or new.is_admin is distinct from old.is_admin then
    raise exception 'Not permitted to change identity or administrator fields' using errcode = '42501';
  end if;
  if (new.status, new.deactivated_at, new.deactivated_by)
       is distinct from (old.status, old.deactivated_at, old.deactivated_by) then
    if not private.is_admin() then
      raise exception 'Only administrators can change account status' using errcode = '42501';
    end if;
    if new.id = auth.uid() then
      raise exception 'Administrators cannot deactivate their own account' using errcode = '42501';
    end if;
    if new.status = 'deactivated' then
      new.deactivated_at := now();
      new.deactivated_by := auth.uid();
    else
      new.deactivated_at := null;
      new.deactivated_by := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_update before update on public.profiles
  for each row execute function private.guard_profile_update();

-- ---------------------------------------------------------------------------
-- 4. Membership / permission / invitation guards
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER so the cascading revocation of approval permissions is not
-- limited by the caller's column grants (only admins can reach this UPDATE).
create or replace function private.guard_membership_update()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.organisation_id <> old.organisation_id or new.user_id <> old.user_id then
    raise exception 'Membership organisation and user are immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status = 'deactivated' then
      new.deactivated_at := now();
      new.deactivated_by := auth.uid();
      -- Losing membership always revokes approval authority in that organisation.
      update public.artwork_approval_permissions
         set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Membership deactivated'
       where organisation_id = new.organisation_id and user_id = new.user_id and revoked_at is null;
    else
      new.deactivated_at := null;
      new.deactivated_by := null;
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_update before update on public.organisation_memberships
  for each row execute function private.guard_membership_update();

-- Approval permissions are grant-then-revoke only: no edits, no un-revoking.
create or replace function private.guard_approval_permission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.organisation_memberships m
      where m.organisation_id = new.organisation_id and m.user_id = new.user_id and m.status = 'active'
    ) then
      raise exception 'Approver must be an active member of the organisation' using errcode = '23514';
    end if;
    new.revoked_at := null;
    new.revoked_by := null;
    new.revoke_reason := null;
    new.granted_at := now();
    if current_user = 'authenticated' then
      new.granted_by := auth.uid();
    end if;
    return new;
  end if;

  -- UPDATE
  if old.revoked_at is not null then
    raise exception 'Approval permission is already revoked; grant a new one instead' using errcode = '42501';
  end if;
  if (new.organisation_id, new.user_id, new.project_id, new.granted_by, new.granted_at)
       is distinct from (old.organisation_id, old.user_id, old.project_id, old.granted_by, old.granted_at) then
    raise exception 'Approval permissions cannot be edited, only revoked' using errcode = '42501';
  end if;
  if new.revoked_at is null then
    raise exception 'Only revocation is permitted' using errcode = '42501';
  end if;
  new.revoked_at := now();
  if current_user = 'authenticated' then
    new.revoked_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger guard_write before insert or update on public.artwork_approval_permissions
  for each row execute function private.guard_approval_permission();

create or replace function private.guard_invitation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.invited_by := auth.uid();
    new.send_count := 0;
    new.last_sent_at := null;
    new.accepted_at := null;
    new.accepted_by := null;
    new.revoked_at := null;
    new.revoked_by := null;
    if new.expires_at > now() + interval '14 days' or new.expires_at <= now() then
      new.expires_at := now() + interval '7 days';
    end if;
    return new;
  end if;
  -- UPDATE through the API: administrators may only revoke an open invitation.
  if old.accepted_at is not null or old.revoked_at is not null then
    raise exception 'Invitation is no longer open' using errcode = '42501';
  end if;
  if (new.organisation_id, new.email, new.role, new.expires_at, new.invited_by,
      new.send_count, new.last_sent_at, new.accepted_at, new.accepted_by)
     is distinct from
     (old.organisation_id, old.email, old.role, old.expires_at, old.invited_by,
      old.send_count, old.last_sent_at, old.accepted_at, old.accepted_by) then
    raise exception 'Only revocation is permitted on invitations' using errcode = '42501';
  end if;
  if new.revoked_at is not null then
    new.revoked_at := now();
    new.revoked_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger guard_write before insert or update on public.invitations
  for each row execute function private.guard_invitation();

-- ---------------------------------------------------------------------------
-- 5. Notification outbox
-- ---------------------------------------------------------------------------
create or replace function private.enqueue_notification(
  p_event_type text,
  p_template text,
  p_recipient_user_id uuid,
  p_recipient_email text,
  p_organisation_id uuid,
  p_project_id uuid,
  p_payload jsonb,
  p_dedupe_key text
) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.notification_outbox
    (event_type, template, recipient_user_id, recipient_email, organisation_id, project_id, payload, dedupe_key)
  values
    (p_event_type, p_template, p_recipient_user_id, p_recipient_email, p_organisation_id, p_project_id,
     coalesce(p_payload, '{}'::jsonb), p_dedupe_key)
  on conflict (dedupe_key) do nothing;
$$;

-- Immediate notification to every active Red Cherry administrator.
create or replace function private.notify_admins(
  p_event_type text,
  p_template text,
  p_organisation_id uuid,
  p_project_id uuid,
  p_payload jsonb,
  p_dedupe_prefix text
) returns void
language sql security definer
set search_path = ''
as $$
  select private.enqueue_notification(
    p_event_type, p_template, p.id, p.email, p_organisation_id, p_project_id, p_payload,
    p_dedupe_prefix || ':' || p.id::text)
  from public.profiles p
  where p.is_admin and p.status = 'active';
$$;

-- New invitation => queue the invitation email (token minted at send time).
create or replace function private.on_invitation_created()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.enqueue_notification(
    'invitation.issued', 'invitation', null, new.email, new.organisation_id, null,
    jsonb_build_object('invitation_id', new.id),
    'invitation:' || new.id::text || ':send:1');
  return null;
end;
$$;

create trigger enqueue_email after insert on public.invitations
  for each row execute function private.on_invitation_created();

-- Administrator re-sends an open invitation: extends expiry and queues a new
-- email. The previous link stops working when the new token is minted.
create or replace function public.resend_invitation(p_invitation_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  if not private.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  select * into v_inv from public.invitations where id = p_invitation_id for update;
  if not found or v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'Invitation is not open' using errcode = 'P0002';
  end if;
  update public.invitations set expires_at = now() + interval '7 days' where id = v_inv.id;
  perform private.enqueue_notification(
    'invitation.issued', 'invitation', null, v_inv.email, v_inv.organisation_id, null,
    jsonb_build_object('invitation_id', v_inv.id),
    'invitation:' || v_inv.id::text || ':send:' || (v_inv.send_count + 1)::text);
end;
$$;

-- Service role only: mint a fresh token hash for an open invitation right
-- before its email is sent. Returns NULL if the invitation is no longer open.
create or replace function public.mint_invitation_token(p_invitation_id uuid, p_token_hash bytea)
returns table (email text, organisation_name text, role public.org_role, expires_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
begin
  return query
  update public.invitations i
     set last_sent_at = now(), send_count = i.send_count + 1
    from public.organisations o
   where i.id = p_invitation_id
     and o.id = i.organisation_id
     and o.status = 'active'
     and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  returning i.email::text, o.name, i.role, i.expires_at;

  if found then
    insert into private.invitation_tokens (invitation_id, token_hash)
    values (p_invitation_id, p_token_hash)
    on conflict (invitation_id) do update set token_hash = excluded.token_hash, created_at = now();
  end if;
end;
$$;

-- Service role only: claim due notifications (SKIP LOCKED => safe with
-- concurrent workers; stale `processing` locks are reclaimed).
create or replace function public.claim_notifications(p_worker text, p_limit integer default 20)
returns setof public.notification_outbox
language sql security definer
set search_path = ''
as $$
  update public.notification_outbox n
     set status = 'processing', locked_at = now(), locked_by = p_worker, attempts = n.attempts + 1
   where n.id in (
     select id from public.notification_outbox
      where (status in ('pending', 'failed') and next_attempt_at <= now())
         or (status = 'processing' and locked_at < now() - interval '10 minutes')
      order by next_attempt_at
      limit greatest(1, least(p_limit, 100))
      for update skip locked
   )
  returning n.*;
$$;

-- Service role only: record a delivery attempt. Failures back off
-- exponentially; after max_attempts the row is `dead` and surfaced to admins.
create or replace function public.complete_notification(
  p_id uuid, p_success boolean, p_provider text, p_provider_message_id text default null, p_error text default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v public.notification_outbox;
begin
  select * into v from public.notification_outbox where id = p_id for update;
  if not found then
    raise exception 'Unknown notification %', p_id;
  end if;
  insert into public.notification_deliveries (outbox_id, attempt, provider, provider_message_id, status, error)
  values (p_id, v.attempts, p_provider, p_provider_message_id,
          case when p_success then 'sent'::public.delivery_status else 'failed'::public.delivery_status end,
          left(p_error, 2000));
  if p_success then
    update public.notification_outbox
       set status = 'sent', sent_at = now(), locked_at = null, locked_by = null, last_error = null
     where id = p_id;
  else
    update public.notification_outbox
       set status = case when v.attempts >= v.max_attempts then 'dead'::public.outbox_status
                         else 'failed'::public.outbox_status end,
           next_attempt_at = now() + least(interval '6 hours', interval '1 minute' * power(2, v.attempts)),
           locked_at = null, locked_by = null, last_error = left(p_error, 2000)
     where id = p_id;
  end if;
end;
$$;

-- Administrator: retry a failed / dead notification now.
create or replace function public.retry_notification(p_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  update public.notification_outbox
     set status = 'pending', next_attempt_at = now(),
         max_attempts = greatest(max_attempts, attempts + 3)
   where id = p_id and status in ('failed', 'dead');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Invitation acceptance
-- The role and organisation come ONLY from the invitation row. The caller must
-- be signed in with the invited email address.
-- ---------------------------------------------------------------------------
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email extensions.citext;
  v_inv public.invitations;
begin
  if v_uid is null or p_token is null or char_length(p_token) < 32 then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;

  select email into v_email from public.profiles where id = v_uid and status = 'active';

  select i.* into v_inv
    from private.invitation_tokens t
    join public.invitations i on i.id = t.invitation_id
    join public.organisations o on o.id = i.organisation_id and o.status = 'active'
   where t.token_hash = sha256(convert_to(p_token, 'UTF8'))
   for update of i;

  if not found
     or v_inv.accepted_at is not null
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or v_email is null
     or v_inv.email <> v_email then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;

  insert into public.organisation_memberships (organisation_id, user_id, role, status, created_by)
  values (v_inv.organisation_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  on conflict (organisation_id, user_id)
  do update set role = excluded.role, status = 'active';

  -- The token hash is kept so a re-used link can say "already accepted";
  -- it can never be redeemed again because accepted_at is now set.
  update public.invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;

  perform private.log_activity('invitation.accepted', 'invitations', v_inv.id::text, v_inv.organisation_id);
  return v_inv.organisation_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Formal artwork approval (spec §10)
-- The ONLY way to create an artwork_approvals row. Re-validates everything
-- server-side, independent of the user interface.
-- ---------------------------------------------------------------------------
create or replace function public.approve_artwork(
  p_artwork_version_id uuid,
  p_declaration_version text,
  p_confirmed boolean,
  p_idempotency_key uuid
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_version public.artwork_versions;
  v_project public.projects;
  v_file public.project_files;
  v_decl public.approval_declarations;
  v_permission uuid;
  v_result public.artwork_approvals;
begin
  if v_uid is null or not private.session_ok() then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true then
    raise exception 'approval_not_confirmed' using errcode = 'P0001';
  end if;
  if p_idempotency_key is null then
    raise exception 'approval_idempotency_key_required' using errcode = 'P0001';
  end if;

  -- Idempotent retry of the same request returns the original record.
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.approver_id = v_uid and v_existing.artwork_version_id = p_artwork_version_id then
      return v_existing;
    end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;

  -- Lock the version row so publish / supersede cannot race with approval.
  select * into v_version from public.artwork_versions where id = p_artwork_version_id for update;
  if not found or not private.can_access_project(v_version.project_id) then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;

  if v_version.status <> 'published' then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;

  select * into v_project from public.projects where id = v_version.project_id;
  if v_project.status in ('archived', 'completed') then
    raise exception 'approval_project_closed' using errcode = 'P0001';
  end if;

  v_permission := private.active_approval_permission(v_version.project_id, v_uid);
  if v_permission is null then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;

  select * into v_file from public.project_files where id = v_version.file_id;
  if v_file.status <> 'available' or v_file.scan_status <> 'clean' then
    raise exception 'approval_file_not_released' using errcode = 'P0001';
  end if;

  select * into v_decl from public.approval_declarations where version = p_declaration_version and is_current;
  if not found then
    raise exception 'approval_declaration_outdated' using errcode = 'P0001';
  end if;

  -- Already approved by this user (different key): return the existing record.
  select * into v_existing from public.artwork_approvals
   where artwork_version_id = v_version.id and approver_id = v_uid;
  if found then
    return v_existing;
  end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, permission_id,
    declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key
  ) values (
    v_version.organisation_id, v_version.project_id, v_version.id, v_uid, v_permission,
    v_decl.version, v_decl.body, v_project.title, v_version.version_number,
    v_file.original_filename, v_file.sha256, p_idempotency_key
  ) returning * into v_result;

  update public.projects set status = 'approved' where id = v_project.id;

  perform private.log_activity(
    'artwork.approved', 'artwork_approvals', v_result.id::text, v_result.organisation_id, v_result.project_id,
    jsonb_build_object('artwork_version_id', v_version.id, 'version_number', v_version.version_number),
    true);

  perform private.notify_admins(
    'artwork.approved', 'admin_artwork_approved', v_result.organisation_id, v_result.project_id,
    jsonb_build_object('approval_id', v_result.id, 'project_title', v_project.title,
                       'project_reference', v_project.reference, 'version_number', v_version.version_number),
    'approval:' || v_result.id::text);

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Function privileges
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.approve_artwork(uuid, text, boolean, uuid) to authenticated;
grant execute on function public.resend_invitation(uuid) to authenticated;
grant execute on function public.retry_notification(uuid) to authenticated;
grant execute on function public.mint_invitation_token(uuid, bytea) to service_role;
grant execute on function public.claim_notifications(text, integer) to service_role;
grant execute on function public.complete_notification(uuid, boolean, text, text, text) to service_role;
