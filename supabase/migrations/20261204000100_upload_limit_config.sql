-- =============================================================================
-- Migration 014 — one validated upload-size setting (Stage 3 brief §2, §18)
--
-- Active limit at launch: 50 MB. Architectural maximum: 100 MB (Supabase Pro).
-- Every layer reads this one value: the upload-slot check (together with the
-- storage bucket limit), the scan worker and the UI configuration.
-- Raise later with scripts/set-upload-limit.mjs --mb 100 AFTER upgrading the
-- Supabase plan and its global storage limit.
-- =============================================================================
create table public.app_settings (
  id                boolean primary key default true check (id),   -- singleton row
  max_upload_bytes  bigint not null default 52428800
                    check (max_upload_bytes between 1 and 104857600),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.profiles (id)
);
insert into public.app_settings (id) values (true);

alter table public.app_settings enable row level security;
alter table public.app_settings force row level security;
grant select on public.app_settings to authenticated;
grant all on public.app_settings to service_role;
create policy app_settings_admin_read on public.app_settings for select to authenticated using ((select private.is_admin()));

create or replace function private.max_upload_bytes()
returns bigint
language sql stable security definer
set search_path = ''
as $$ select coalesce((select max_upload_bytes from public.app_settings where id), 52428800); $$;
revoke execute on function private.max_upload_bytes() from public, anon;
grant execute on function private.max_upload_bytes() to authenticated, service_role;

-- Service role (scan worker): read the active limit.
create or replace function public.get_max_upload_bytes()
returns bigint
language sql stable
set search_path = ''
as $$ select private.max_upload_bytes(); $$;
revoke execute on function public.get_max_upload_bytes() from public, anon, authenticated;
grant execute on function public.get_max_upload_bytes() to service_role;

create or replace function public.create_upload_slot(
  p_category public.file_category,
  p_filename text,
  p_size_bytes bigint,
  p_mime_type text default null,
  p_project_id uuid default null,
  p_job_request_id uuid default null,
  p_client_visible boolean default true
) returns table (file_id uuid, bucket text, object_path text, max_bytes bigint)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := private.is_admin();
  v_org uuid;
  v_limit bigint;
  v_id uuid := gen_random_uuid();
  v_path text;
  v_req public.job_requests;
  v_project public.projects;
  v_visible boolean;
begin
  if v_uid is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if (p_project_id is null) = (p_job_request_id is null) then raise exception 'upload_target_required' using errcode = 'P0001'; end if;

  if p_project_id is not null then
    select * into v_project from public.projects where id = p_project_id;
    if not found or not private.can_access_project(p_project_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
    if not v_admin and v_project.status in ('archived', 'completed', 'declined') then
      raise exception 'project_closed' using errcode = 'P0001';
    end if;
    v_org := v_project.organisation_id;
  else
    select * into v_req from public.job_requests where id = p_job_request_id;
    if not found or not (v_admin or (private.is_org_member(v_req.organisation_id)
                                     and (v_req.submitted_by = v_uid or private.is_org_manager(v_req.organisation_id))
                                     and v_req.status in ('draft', 'submitted', 'under_review', 'awaiting_information'))) then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
    if p_category not in ('request_attachment', 'moodboard_image') then
      raise exception 'upload_category_not_allowed' using errcode = 'P0001';
    end if;
    v_org := v_req.organisation_id;
  end if;

  if not v_admin and p_category not in ('source', 'request_attachment', 'message_attachment', 'moodboard_image', 'feedback') then
    raise exception 'upload_category_not_allowed' using errcode = '42501';
  end if;
  if p_filename is null or p_filename ~ '[[:cntrl:]/\\]' or not private.allowed_upload_extension(p_filename) then
    raise exception 'upload_type_not_allowed' using errcode = 'P0001';
  end if;
  if p_category = 'moodboard_image' and lower(p_filename) !~ '\.(jpe?g|png|webp)$' then
    raise exception 'upload_type_not_allowed' using errcode = 'P0001', hint = 'Mood board images must be JPG, PNG or WEBP';
  end if;

  -- Effective limit = the lower of the validated app setting and the bucket limit.
  select file_size_limit into v_limit from storage.buckets where id = 'quarantine';
  v_limit := least(coalesce(v_limit, private.max_upload_bytes()), private.max_upload_bytes());
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > v_limit then
    raise exception 'upload_too_large' using errcode = 'P0001', detail = v_limit::text;
  end if;

  -- Visibility: clients' uploads are shared with the project team; admins
  -- choose; working files are always internal.
  -- Proof files stay invisible to clients until their version is published.
  v_visible := case when p_category in ('working_file', 'proof') then false when v_admin then coalesce(p_client_visible, true) else true end;
  v_path := v_org::text || '/' || v_id::text || '/' || private.safe_object_name(p_filename);

  insert into public.project_files (id, organisation_id, project_id, job_request_id, uploaded_by, category, bucket,
                                    object_path, original_filename, mime_type, size_bytes, client_visible)
  values (v_id, v_org, p_project_id, p_job_request_id, v_uid, p_category, 'quarantine',
          v_path, trim(p_filename), left(p_mime_type, 255), p_size_bytes, v_visible);

  return query select v_id, 'quarantine'::text, v_path, v_limit;
end;
$$;

