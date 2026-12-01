-- =============================================================================
-- Migration 007: decisions of 1 Dec 2026 (see docs/decisions.md)
--
-- 1. Start on the Supabase Free plan  -> per-file upload limit 50 MB.
--    The 100 MB database ceiling stays; raise the bucket limits with
--    scripts/set-upload-limit.mjs --mb 100 after upgrading to Pro.
-- 2. Red Cherry administrators may RECORD an approval that the client gave
--    outside the portal (email, phone, in person), stating the channel, who
--    approved, and when. Client portal approvals are unchanged and still
--    require designated approver authority.
-- =============================================================================

-- 1. Upload limit ----------------------------------------------------------------
update storage.buckets
   set file_size_limit = 52428800  -- 50 MB (Supabase Free plan maximum)
 where id in ('quarantine', 'project-files');

-- 2. Admin-recorded approvals --------------------------------------------------
create type public.approval_channel as enum ('portal', 'email', 'phone', 'in_person', 'other');

alter table public.artwork_approvals
  alter column approver_id drop not null,
  alter column permission_id drop not null,
  add column channel public.approval_channel not null default 'portal',
  add column recorded_by uuid references public.profiles (id),
  add column client_contact_name text check (char_length(client_contact_name) between 2 and 200),
  add column client_contact_user_id uuid references public.profiles (id),
  add column received_at timestamptz,
  add column evidence_notes text check (char_length(evidence_notes) <= 5000),
  add column evidence_file_id uuid,
  add constraint artwork_approvals_evidence_file_fk
    foreign key (evidence_file_id, organisation_id) references public.project_files (id, organisation_id),
  -- A portal approval is made by a designated approver; a recorded approval
  -- always names the client contact, the channel and when it was received.
  add constraint artwork_approvals_channel_shape check (
    (channel = 'portal'
      and approver_id is not null and permission_id is not null and recorded_by is null)
    or
    (channel <> 'portal'
      and approver_id is null and permission_id is null
      and recorded_by is not null and client_contact_name is not null and received_at is not null)
  );

comment on column public.artwork_approvals.channel is
  'portal = approved in the portal by a designated client approver; otherwise received by Red Cherry via this channel and recorded by an administrator.';

-- One recorded (off-portal) approval per artwork version.
create unique index artwork_approvals_one_recorded_per_version
  on public.artwork_approvals (artwork_version_id) where channel <> 'portal';

insert into public.approval_declarations (version, body, is_current) values (
  'recorded-v1',
  'Approval of this specific artwork version was given by the client outside the portal and recorded by '
  || 'Red Cherry Marketing & Design. The channel, client contact, date received and supporting notes are '
  || 'stored with this record.',
  false
);

create or replace function public.record_artwork_approval(
  p_artwork_version_id uuid,
  p_channel public.approval_channel,
  p_client_contact_name text,
  p_received_at timestamptz,
  p_evidence_notes text,
  p_idempotency_key uuid,
  p_client_contact_user_id uuid default null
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
  v_name text := nullif(trim(p_client_contact_name), '');
  v_result public.artwork_approvals;
begin
  if not private.is_admin() then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;
  if p_channel is null or p_channel = 'portal' then
    raise exception 'approval_channel_required' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) < 2 then
    raise exception 'approval_contact_required' using errcode = 'P0001';
  end if;
  if p_received_at is null or p_received_at > now() + interval '5 minutes' then
    raise exception 'approval_received_at_invalid' using errcode = 'P0001';
  end if;
  if p_idempotency_key is null then
    raise exception 'approval_idempotency_key_required' using errcode = 'P0001';
  end if;

  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.recorded_by = v_uid and v_existing.artwork_version_id = p_artwork_version_id then
      return v_existing;
    end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;

  select * into v_version from public.artwork_versions where id = p_artwork_version_id for update;
  if not found then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  if v_version.status <> 'published' then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;

  select * into v_project from public.projects where id = v_version.project_id;
  if v_project.status in ('archived', 'completed') then
    raise exception 'approval_project_closed' using errcode = 'P0001';
  end if;

  select * into v_file from public.project_files where id = v_version.file_id;
  if v_file.status <> 'available' or v_file.scan_status <> 'clean' then
    raise exception 'approval_file_not_released' using errcode = 'P0001';
  end if;

  if p_client_contact_user_id is not null and not exists (
    select 1 from public.organisation_memberships m
     where m.organisation_id = v_version.organisation_id and m.user_id = p_client_contact_user_id
  ) then
    raise exception 'approval_contact_not_in_organisation' using errcode = 'P0001';
  end if;

  select * into v_existing from public.artwork_approvals
   where artwork_version_id = v_version.id and channel <> 'portal';
  if found then
    return v_existing;
  end if;

  select * into v_decl from public.approval_declarations where version = 'recorded-v1';

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, channel, recorded_by,
    client_contact_name, client_contact_user_id, received_at, evidence_notes,
    declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key
  ) values (
    v_version.organisation_id, v_version.project_id, v_version.id, p_channel, v_uid,
    v_name, p_client_contact_user_id, p_received_at, nullif(trim(p_evidence_notes), ''),
    v_decl.version, v_decl.body, v_project.title, v_version.version_number,
    v_file.original_filename, v_file.sha256, p_idempotency_key
  ) returning * into v_result;

  update public.projects set status = 'approved' where id = v_project.id;

  perform private.log_activity(
    'artwork.approval_recorded', 'artwork_approvals', v_result.id::text, v_result.organisation_id, v_result.project_id,
    jsonb_build_object('artwork_version_id', v_version.id, 'version_number', v_version.version_number,
                       'channel', p_channel, 'client_contact_name', v_name, 'received_at', p_received_at),
    true);

  return v_result;
end;
$$;

revoke execute on function public.record_artwork_approval(uuid, public.approval_channel, text, timestamptz, text, uuid, uuid)
  from public, anon;
grant execute on function public.record_artwork_approval(uuid, public.approval_channel, text, timestamptz, text, uuid, uuid)
  to authenticated;
