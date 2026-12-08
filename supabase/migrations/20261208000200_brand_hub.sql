-- Enhancement E2a (spec v1.5 §4) — permanent client Brand Hub.
--
-- * Every organisation has one brand profile by default; more are optional
--   (parent companies, product ranges). A profile can be restricted to named
--   members; otherwise everyone in the organisation sees it.
-- * Assets keep every version. Each version REFERENCES a stored file
--   (project_files) — nothing is copied. Replacing a logo adds a version; the
--   job requests and projects that referenced the old version still point at it.
-- * Client uploads start as "pending verification"; Red Cherry approves them.
-- * A file still referenced by the Brand Hub, a request/project reference or an
--   approval cannot be deleted.
-- * Uploads reuse the existing validation, 50 MB limit, quarantine and scan.

-- ---------------------------------------------------------------------------
-- Brand profiles
-- ---------------------------------------------------------------------------
create table public.brand_profiles (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id),
  name             text not null check (char_length(name) between 1 and 200),
  description      text check (char_length(description) <= 2000),
  is_default       boolean not null default false,
  restricted       boolean not null default false,       -- only named members (plus Red Cherry) can see it
  clients_can_edit boolean not null default true,        -- client managers may add/update assets
  archived_at      timestamptz,
  created_by       uuid default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organisation_id)
);
create unique index brand_profiles_one_default on public.brand_profiles (organisation_id) where is_default;
create trigger touch before update on public.brand_profiles for each row execute function private.touch_updated_at();
create trigger audit after insert or update on public.brand_profiles for each row execute function private.audit_row();

create table public.brand_profile_members (
  brand_profile_id uuid not null,
  organisation_id  uuid not null,
  user_id          uuid not null references public.profiles (id),
  added_by         uuid default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  primary key (brand_profile_id, user_id),
  foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id) on delete cascade,
  foreign key (organisation_id, user_id) references public.organisation_memberships (organisation_id, user_id) on delete cascade
);
create trigger audit after insert or delete on public.brand_profile_members for each row execute function private.audit_row();

-- One default brand per existing organisation, and for every new one.
insert into public.brand_profiles (organisation_id, name, is_default, created_by)
select o.id, o.name, true, null from public.organisations o;

create or replace function private.create_default_brand()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.brand_profiles (organisation_id, name, is_default) values (new.id, new.name, true);
  return null;
end;
$$;
create trigger default_brand after insert on public.organisations for each row execute function private.create_default_brand();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function private.can_view_brand(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.brand_profiles b
     where b.id = p_profile and b.archived_at is null and private.is_org_member(b.organisation_id)
       and (not b.restricted or exists (select 1 from public.brand_profile_members m where m.brand_profile_id = b.id and m.user_id = auth.uid())));
$$;

create or replace function private.can_edit_brand(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.brand_profiles b
     where b.id = p_profile and b.clients_can_edit and private.is_org_manager(b.organisation_id) and private.can_view_brand(b.id));
$$;
revoke execute on function private.can_view_brand(uuid), private.can_edit_brand(uuid) from public, anon;
grant execute on function private.can_view_brand(uuid), private.can_edit_brand(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Brand Hub files: project_files rows that belong to a brand profile
-- ---------------------------------------------------------------------------
alter table public.project_files
  add column brand_profile_id uuid,
  add constraint project_files_brand_fk foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id);
alter table public.project_files drop constraint project_files_check;   -- (project_id or job_request_id)
alter table public.project_files add constraint project_files_has_owner
  check (project_id is not null or job_request_id is not null or brand_profile_id is not null);
alter table public.project_files add constraint project_files_brand_category
  check ((category = 'brand_asset') = (brand_profile_id is not null and project_id is null and job_request_id is null));

-- ---------------------------------------------------------------------------
-- Assets and versions
-- ---------------------------------------------------------------------------
create table public.brand_assets (
  id                 uuid primary key default gen_random_uuid(),
  organisation_id    uuid not null,
  brand_profile_id   uuid not null,
  section            public.brand_asset_section not null,
  title              text not null check (char_length(title) between 1 and 200),
  variant            text check (char_length(variant) <= 100),          -- e.g. Primary, Secondary, Icon mark, Monochrome
  usage              text check (usage in ('print', 'digital', 'both')),
  description        text check (char_length(description) <= 2000),
  status             public.brand_asset_status not null default 'pending_verification',
  current_version_id uuid,
  source_project_id  uuid references public.projects (id),               -- set when promoted from a project
  created_by         uuid default auth.uid() references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  verified_by        uuid references public.profiles (id),
  verified_at        timestamptz,
  unique (id, organisation_id),
  foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id)
);
create index on public.brand_assets (brand_profile_id, section);
create trigger touch before update on public.brand_assets for each row execute function private.touch_updated_at();
create trigger audit after insert or update on public.brand_assets for each row execute function private.audit_row();

create table public.brand_asset_versions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  asset_id         uuid not null,
  version_number   integer not null check (version_number > 0),
  file_id          uuid not null,
  note             text check (char_length(note) <= 1000),
  created_by       uuid default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  unique (asset_id, version_number),
  unique (id, organisation_id),
  foreign key (asset_id, organisation_id) references public.brand_assets (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
create index on public.brand_asset_versions (file_id);
create trigger append_only before update or delete on public.brand_asset_versions for each row execute function private.reject_mutation();
create trigger audit after insert on public.brand_asset_versions for each row execute function private.audit_row();
alter table public.brand_assets add constraint brand_assets_current_version_fk
  foreign key (current_version_id, organisation_id) references public.brand_asset_versions (id, organisation_id);

-- ---------------------------------------------------------------------------
-- Colours, typography, messaging
-- ---------------------------------------------------------------------------
create table public.brand_colours (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  brand_profile_id uuid not null,
  name             text not null check (char_length(name) between 1 and 100),
  hex              text not null check (hex ~ '^#[0-9A-Fa-f]{6}$'),
  rgb              text check (rgb ~ '^\d{1,3},\s?\d{1,3},\s?\d{1,3}$'),
  cmyk             text check (cmyk ~ '^\d{1,3},\s?\d{1,3},\s?\d{1,3},\s?\d{1,3}$'),
  pantone          text check (char_length(pantone) <= 60),
  role             text not null default 'primary' check (role in ('primary', 'secondary')),
  usage_notes      text check (char_length(usage_notes) <= 1000),
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id)
);
create table public.brand_typography (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  brand_profile_id uuid not null,
  role             text not null default 'primary' check (role in ('primary', 'secondary', 'other')),
  family           text not null check (char_length(family) between 1 and 120),
  weights          text check (char_length(weights) <= 200),
  usage_notes      text check (char_length(usage_notes) <= 1000),
  source_url       text check (source_url is null or private.is_safe_preview_url(source_url)),
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id)
);
create table public.brand_messaging (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  brand_profile_id uuid not null,
  kind             public.brand_message_kind not null,
  body             text not null check (char_length(body) between 1 and 4000),
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  foreign key (brand_profile_id, organisation_id) references public.brand_profiles (id, organisation_id)
);
create trigger audit after insert or update or delete on public.brand_colours for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.brand_typography for each row execute function private.audit_row();
create trigger audit after insert or update or delete on public.brand_messaging for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- References from job requests and projects to an EXACT asset version
-- ---------------------------------------------------------------------------
create table public.project_brand_asset_references (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  asset_version_id uuid not null,
  job_request_id   uuid,
  project_id       uuid,
  added_by         uuid default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  check ((job_request_id is null) <> (project_id is null)),
  foreign key (asset_version_id, organisation_id) references public.brand_asset_versions (id, organisation_id),
  foreign key (job_request_id) references public.job_requests (id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id)
);
create unique index brand_refs_request_unique on public.project_brand_asset_references (asset_version_id, job_request_id) where job_request_id is not null;
create unique index brand_refs_project_unique on public.project_brand_asset_references (asset_version_id, project_id) where project_id is not null;
create trigger audit after insert or delete on public.project_brand_asset_references for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['brand_profiles', 'brand_profile_members', 'brand_assets', 'brand_asset_versions', 'brand_colours',
                           'brand_typography', 'brand_messaging', 'project_brand_asset_references'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create policy brand_profiles_select on public.brand_profiles for select to authenticated using (private.can_view_brand(id));
grant insert (organisation_id, name, description, restricted, clients_can_edit), update (name, description, restricted, clients_can_edit, archived_at) on public.brand_profiles to authenticated;
create policy brand_profiles_admin_insert on public.brand_profiles for insert to authenticated with check ((select private.is_admin()));
create policy brand_profiles_admin_update on public.brand_profiles for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy brand_members_select on public.brand_profile_members for select to authenticated using (private.can_view_brand(brand_profile_id));
grant insert (brand_profile_id, organisation_id, user_id), delete on public.brand_profile_members to authenticated;
create policy brand_members_admin_insert on public.brand_profile_members for insert to authenticated with check ((select private.is_admin()));
create policy brand_members_admin_delete on public.brand_profile_members for delete to authenticated using ((select private.is_admin()));

-- Assets and versions change only through the functions below.
create policy brand_assets_select on public.brand_assets for select to authenticated using (private.can_view_brand(brand_profile_id));
create policy brand_versions_select on public.brand_asset_versions for select to authenticated using (
  exists (select 1 from public.brand_assets a where a.id = asset_id and private.can_view_brand(a.brand_profile_id)));

-- Colours, typography, messaging: editors write directly (validated by CHECKs).
do $$
declare t text;
begin
  foreach t in array array['brand_colours', 'brand_typography', 'brand_messaging'] loop
    execute format('grant insert, update, delete on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.can_view_brand(brand_profile_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_edit_brand(brand_profile_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_edit_brand(brand_profile_id)) with check (private.can_edit_brand(brand_profile_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_edit_brand(brand_profile_id))', t || '_delete', t);
  end loop;
end $$;

create policy brand_refs_select on public.project_brand_asset_references for select to authenticated using (
  (project_id is not null and private.can_access_project(project_id))
  or (job_request_id is not null and private.can_access_job_request(job_request_id)));

-- Brand Hub files are visible to people who can see the brand, and an
-- asset version referenced by a request/project is visible to its team.
create policy project_files_brand_select on public.project_files for select to authenticated using (
  project_files.status = 'available' and (
    (project_files.brand_profile_id is not null and private.can_view_brand(project_files.brand_profile_id))
    or exists (select 1 from public.brand_asset_versions v join public.brand_assets a on a.id = v.asset_id
                where v.file_id = project_files.id and private.can_view_brand(a.brand_profile_id))
    or exists (select 1 from public.brand_asset_versions v join public.project_brand_asset_references r on r.asset_version_id = v.id
                where v.file_id = project_files.id
                  and ((r.project_id is not null and private.can_access_project(r.project_id))
                       or (r.job_request_id is not null and private.can_access_job_request(r.job_request_id))))
  ));

-- ---------------------------------------------------------------------------
-- Upload slot for a brand profile (same validation and limit as every upload)
-- ---------------------------------------------------------------------------
create or replace function public.create_brand_upload_slot(p_brand_profile_id uuid, p_filename text, p_size_bytes bigint, p_mime_type text default null)
returns table (file_id uuid, bucket text, object_path text, max_bytes bigint)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.brand_profiles;
  v_limit bigint;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  if auth.uid() is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_profile from public.brand_profiles where id = p_brand_profile_id;
  if not found or v_profile.archived_at is not null or not private.can_edit_brand(v_profile.id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_filename is null or p_filename ~ '[[:cntrl:]/\\]' or not private.allowed_upload_extension(p_filename) then
    raise exception 'upload_type_not_allowed' using errcode = 'P0001';
  end if;
  select file_size_limit into v_limit from storage.buckets where id = 'quarantine';
  v_limit := least(coalesce(v_limit, private.max_upload_bytes()), private.max_upload_bytes());
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > v_limit then
    raise exception 'upload_too_large' using errcode = 'P0001', detail = v_limit::text;
  end if;
  v_path := v_profile.organisation_id::text || '/' || v_id::text || '/' || private.safe_object_name(p_filename);
  insert into public.project_files (id, organisation_id, brand_profile_id, uploaded_by, category, bucket, object_path,
                                    original_filename, mime_type, size_bytes, client_visible)
  values (v_id, v_profile.organisation_id, v_profile.id, auth.uid(), 'brand_asset', 'quarantine', v_path,
          btrim(p_filename), left(p_mime_type, 255), p_size_bytes, true);
  return query select v_id, 'quarantine'::text, v_path, v_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- Asset workflows
-- ---------------------------------------------------------------------------
create or replace function public.add_brand_asset(
  p_brand_profile_id uuid, p_section public.brand_asset_section, p_title text, p_file_id uuid,
  p_variant text default null, p_usage text default null, p_description text default null
) returns public.brand_assets
language plpgsql security definer
set search_path = ''
as $$
declare
  v_profile public.brand_profiles;
  v_file public.project_files;
  v_asset public.brand_assets;
  v_version uuid;
begin
  select * into v_profile from public.brand_profiles where id = p_brand_profile_id;
  if not found or v_profile.archived_at is not null or not private.can_edit_brand(v_profile.id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found or v_file.brand_profile_id is distinct from v_profile.id or v_file.status in ('pending_upload', 'rejected', 'deleted')
     or (not private.is_admin() and v_file.uploaded_by <> auth.uid()) then
    raise exception 'invalid_brand_file' using errcode = '42501';
  end if;
  if exists (select 1 from public.brand_asset_versions where file_id = v_file.id) then raise exception 'invalid_brand_file' using errcode = '42501'; end if;
  insert into public.brand_assets (organisation_id, brand_profile_id, section, title, variant, usage, description, status, verified_by, verified_at)
  values (v_profile.organisation_id, v_profile.id, p_section, btrim(p_title), nullif(btrim(coalesce(p_variant, '')), ''), p_usage,
          nullif(btrim(coalesce(p_description, '')), ''),
          case when private.is_admin() then 'approved'::public.brand_asset_status else 'pending_verification'::public.brand_asset_status end,
          case when private.is_admin() then auth.uid() end, case when private.is_admin() then now() end)
  returning * into v_asset;
  insert into public.brand_asset_versions (organisation_id, asset_id, version_number, file_id)
  values (v_asset.organisation_id, v_asset.id, 1, v_file.id) returning id into v_version;
  update public.brand_assets set current_version_id = v_version where id = v_asset.id returning * into v_asset;
  perform private.log_activity('brand_asset.created', 'brand_assets', v_asset.id::text, v_asset.organisation_id, null,
    jsonb_build_object('title', v_asset.title, 'section', v_asset.section, 'filename', v_file.original_filename), true);
  if not private.is_admin() then
    perform private.notify_admins('brand_asset.created', 'admin_brand_asset_pending', v_asset.organisation_id, null,
      jsonb_build_object('asset_id', v_asset.id, 'title', v_asset.title, 'organisation_id', v_asset.organisation_id,
                         'organisation_name', (select name from public.organisations where id = v_asset.organisation_id)),
      'brand-asset:' || v_asset.id::text);
  end if;
  return v_asset;
end;
$$;

-- Replace an asset's file: a NEW version; older versions stay (and stay referenced).
create or replace function public.add_brand_asset_version(p_asset_id uuid, p_file_id uuid, p_note text default null)
returns public.brand_asset_versions
language plpgsql security definer
set search_path = ''
as $$
declare
  v_asset public.brand_assets;
  v_file public.project_files;
  v_version public.brand_asset_versions;
begin
  select * into v_asset from public.brand_assets where id = p_asset_id for update;
  if not found or not private.can_edit_brand(v_asset.brand_profile_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v_asset.status = 'archived' then raise exception 'asset_archived' using errcode = 'P0001'; end if;
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found or v_file.brand_profile_id is distinct from v_asset.brand_profile_id or v_file.status in ('pending_upload', 'rejected', 'deleted')
     or (not private.is_admin() and v_file.uploaded_by <> auth.uid())
     or exists (select 1 from public.brand_asset_versions where file_id = v_file.id) then
    raise exception 'invalid_brand_file' using errcode = '42501';
  end if;
  insert into public.brand_asset_versions (organisation_id, asset_id, version_number, file_id, note)
  values (v_asset.organisation_id, v_asset.id,
          (select coalesce(max(version_number), 0) + 1 from public.brand_asset_versions where asset_id = v_asset.id),
          v_file.id, left(nullif(btrim(coalesce(p_note, '')), ''), 1000))
  returning * into v_version;
  update public.brand_assets
     set current_version_id = v_version.id,
         -- A client's replacement needs Red Cherry's verification again.
         status = case when private.is_admin() then status else 'pending_verification'::public.brand_asset_status end
   where id = v_asset.id;
  perform private.log_activity('brand_asset.replaced', 'brand_assets', v_asset.id::text, v_asset.organisation_id, null,
    jsonb_build_object('title', v_asset.title, 'version_number', v_version.version_number, 'filename', v_file.original_filename), true);
  return v_version;
end;
$$;

create or replace function public.set_brand_asset_status(p_asset_id uuid, p_status public.brand_asset_status)
returns public.brand_assets
language plpgsql security definer
set search_path = ''
as $$
declare v_asset public.brand_assets;
begin
  select * into v_asset from public.brand_assets where id = p_asset_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Red Cherry verifies; editors may archive their own brand's assets.
  if not (private.is_admin() or (p_status = 'archived' and private.can_edit_brand(v_asset.brand_profile_id))) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  update public.brand_assets
     set status = p_status,
         verified_by = case when p_status = 'approved' then auth.uid() else verified_by end,
         verified_at = case when p_status = 'approved' then now() else verified_at end
   where id = v_asset.id returning * into v_asset;
  perform private.log_activity('brand_asset.status_changed', 'brand_assets', v_asset.id::text, v_asset.organisation_id, null,
    jsonb_build_object('title', v_asset.title, 'to', p_status), true);
  return v_asset;
end;
$$;

-- Red Cherry promotes a delivered/approved project file into the Brand Hub (no copy).
create or replace function public.promote_file_to_brand_hub(
  p_file_id uuid, p_brand_profile_id uuid, p_section public.brand_asset_section, p_title text, p_description text default null
) returns public.brand_assets
language plpgsql security definer
set search_path = ''
as $$
declare
  v_file public.project_files;
  v_profile public.brand_profiles;
  v_asset public.brand_assets;
  v_version uuid;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_profile from public.brand_profiles where id = p_brand_profile_id;
  select * into v_file from public.project_files where id = p_file_id;
  if v_profile.id is null or v_file.id is null or v_file.organisation_id <> v_profile.organisation_id
     or v_file.status <> 'available' or v_file.category not in ('deliverable', 'proof', 'client_document') then
    raise exception 'invalid_brand_file' using errcode = 'P0001';
  end if;
  insert into public.brand_assets (organisation_id, brand_profile_id, section, title, description, status, source_project_id, verified_by, verified_at)
  values (v_profile.organisation_id, v_profile.id, p_section, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
          'approved', v_file.project_id, auth.uid(), now())
  returning * into v_asset;
  insert into public.brand_asset_versions (organisation_id, asset_id, version_number, file_id)
  values (v_asset.organisation_id, v_asset.id, 1, v_file.id) returning id into v_version;
  update public.brand_assets set current_version_id = v_version where id = v_asset.id returning * into v_asset;
  perform private.log_activity('brand_asset.promoted', 'brand_assets', v_asset.id::text, v_asset.organisation_id, v_file.project_id,
    jsonb_build_object('title', v_asset.title, 'filename', v_file.original_filename), true);
  return v_asset;
end;
$$;

-- Attach the CURRENT version of an asset to a draft request or an open project.
create or replace function public.reference_brand_asset(p_asset_id uuid, p_job_request_id uuid default null, p_project_id uuid default null)
returns public.project_brand_asset_references
language plpgsql security definer
set search_path = ''
as $$
declare
  v_asset public.brand_assets;
  v_req public.job_requests;
  v_project public.projects;
  v_ref public.project_brand_asset_references;
begin
  if (p_job_request_id is null) = (p_project_id is null) then raise exception 'reference_target_required' using errcode = '22023'; end if;
  select * into v_asset from public.brand_assets where id = p_asset_id;
  if not found or v_asset.status = 'archived' or v_asset.current_version_id is null or not private.can_view_brand(v_asset.brand_profile_id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_job_request_id is not null then
    select * into v_req from public.job_requests where id = p_job_request_id;
    if not found or v_req.organisation_id <> v_asset.organisation_id
       or not (private.is_admin() or (v_req.status = 'draft' and private.can_access_job_request(v_req.id)
                                      and (v_req.submitted_by = auth.uid() or private.is_org_manager(v_req.organisation_id)))) then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
  else
    select * into v_project from public.projects where id = p_project_id;
    if not found or v_project.organisation_id <> v_asset.organisation_id or not private.can_access_project(v_project.id)
       or v_project.status in ('archived', 'declined', 'completed') then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
  end if;
  insert into public.project_brand_asset_references (organisation_id, asset_version_id, job_request_id, project_id)
  values (v_asset.organisation_id, v_asset.current_version_id, p_job_request_id, p_project_id)
  on conflict do nothing
  returning * into v_ref;
  if v_ref.id is null then
    select * into v_ref from public.project_brand_asset_references
     where asset_version_id = v_asset.current_version_id
       and job_request_id is not distinct from p_job_request_id and project_id is not distinct from p_project_id;
  end if;
  return v_ref;
end;
$$;

create or replace function public.remove_brand_asset_reference(p_reference_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ref public.project_brand_asset_references;
  v_req public.job_requests;
begin
  select * into v_ref from public.project_brand_asset_references where id = p_reference_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_ref.job_request_id is not null then
    select * into v_req from public.job_requests where id = v_ref.job_request_id;
    -- Submitted requests keep their references (they are part of the snapshot).
    if not (private.is_admin() or (v_req.status = 'draft' and (v_req.submitted_by = auth.uid() or private.is_org_manager(v_req.organisation_id)))) then
      raise exception 'not_authorised' using errcode = '42501';
    end if;
  elsif not private.is_admin() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  delete from public.project_brand_asset_references where id = v_ref.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Files still in use cannot be deleted
-- ---------------------------------------------------------------------------
create or replace function private.guard_file_in_use()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'deleted' and old.status <> 'deleted' and (
       exists (select 1 from public.brand_asset_versions where file_id = old.id)
    or exists (select 1 from public.artwork_approval_files where file_id = old.id)
    or exists (select 1 from public.package_final_files where file_id = old.id)) then
    raise exception 'file_in_use' using errcode = '42501', hint = 'This file is part of the Brand Hub or an approval record.';
  end if;
  return new;
end;
$$;
create trigger guard_in_use before update of status on public.project_files for each row execute function private.guard_file_in_use();

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_brand_upload_slot(uuid, text, bigint, text),
  public.add_brand_asset(uuid, public.brand_asset_section, text, uuid, text, text, text),
  public.add_brand_asset_version(uuid, uuid, text),
  public.set_brand_asset_status(uuid, public.brand_asset_status),
  public.promote_file_to_brand_hub(uuid, uuid, public.brand_asset_section, text, text),
  public.reference_brand_asset(uuid, uuid, uuid),
  public.remove_brand_asset_reference(uuid)
  from public, anon;
grant execute on function
  public.create_brand_upload_slot(uuid, text, bigint, text),
  public.add_brand_asset(uuid, public.brand_asset_section, text, uuid, text, text, text),
  public.add_brand_asset_version(uuid, uuid, text),
  public.set_brand_asset_status(uuid, public.brand_asset_status),
  public.promote_file_to_brand_hub(uuid, uuid, public.brand_asset_section, text, text),
  public.reference_brand_asset(uuid, uuid, uuid),
  public.remove_brand_asset_reference(uuid)
  to authenticated;
