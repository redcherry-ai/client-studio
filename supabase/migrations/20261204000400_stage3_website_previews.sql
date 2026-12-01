-- =============================================================================
-- Migration 017 — Stage 3 addendum (v1.4): website previews
--
-- Website review reuses proof packages, versions, feedback, approvals, the
-- outbox and the audit trail. A package has a proof_type; website versions
-- carry the preview URL and an immutable deployment / release reference.
-- The portal never fetches preview URLs server-side (no SSRF surface): it only
-- validates and displays them, and clients open them in a new tab.
-- =============================================================================

create type public.proof_type as enum ('artwork', 'website_preview');
create type public.website_launch_status as enum ('not_ready', 'ready_for_launch', 'launched');

-- ---------------------------------------------------------------------------
-- URL safety: https only, no embedded credentials, no IP / local / internal
-- hosts, no whitespace or quote characters. Used by CHECK constraints and by
-- the page-URL feedback validation.
-- ---------------------------------------------------------------------------
create or replace function private.is_safe_preview_url(p_url text)
returns boolean
language sql immutable
set search_path = ''
as $$
  select p_url is not null
     and char_length(p_url) <= 2000
     and p_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{2,5})?(/[^\s<>"''`\\]*)?$'
     and lower(split_part(split_part(substr(p_url, 9), '/', 1), ':', 1)) !~
         '^(localhost|.*\.local|.*\.internal|.*\.localhost|[0-9.]+|metadata\.google\.internal)$'
     and position('.' in split_part(split_part(substr(p_url, 9), '/', 1), ':', 1)) > 0;
$$;

-- Origin (scheme + host + port) of a URL, for "is this page inside the staging site?".
create or replace function private.url_origin(p_url text)
returns text
language sql immutable
set search_path = ''
as $$ select lower('https://' || split_part(substr(p_url, 9), '/', 1)); $$;

-- ---------------------------------------------------------------------------
-- Packages and versions
-- ---------------------------------------------------------------------------
alter table public.proof_packages
  add column proof_type public.proof_type not null default 'artwork',
  add column website_name text check (char_length(website_name) <= 200),
  add column staging_origin text,
  add column staging_credential_secret_id uuid,
  add column launch_status public.website_launch_status not null default 'not_ready',
  add column ready_for_launch_at timestamptz,
  add column ready_for_launch_by uuid references public.profiles (id),
  add column launched_at timestamptz,
  add column launched_by uuid references public.profiles (id),
  add column live_url text,
  add constraint proof_packages_staging_origin_safe check (staging_origin is null or private.is_safe_preview_url(staging_origin)),
  add constraint proof_packages_live_url_safe check (live_url is null or private.is_safe_preview_url(live_url)),
  add constraint proof_packages_website_fields check (
    proof_type = 'website_preview'
    or (website_name is null and staging_origin is null and staging_credential_secret_id is null
        and launch_status = 'not_ready' and live_url is null));
grant insert (proof_type, website_name, staging_origin), update (website_name, staging_origin) on public.proof_packages to authenticated;
-- Launch status / dates / credentials change only through functions.

alter table public.artwork_versions
  add column preview_url text,
  add column deployment_ref text check (char_length(deployment_ref) between 1 and 200),
  add column source_revision text check (char_length(source_revision) <= 200),
  add constraint artwork_versions_preview_url_safe check (preview_url is null or private.is_safe_preview_url(preview_url));

-- Published versions: website identity is as immutable as artwork files.
create or replace function private.guard_artwork_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'published_artwork_is_immutable' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status = 'draft' then return new; end if;
  if (new.proof_package_id, new.organisation_id, new.project_id, new.version_number, new.file_id, new.notes,
      new.created_by, new.created_at, new.published_at, new.published_by, new.requested_review_date, new.publish_key,
      new.preview_url, new.deployment_ref, new.source_revision)
     is distinct from
     (old.proof_package_id, old.organisation_id, old.project_id, old.version_number, old.file_id, old.notes,
      old.created_by, old.created_at, old.published_at, old.published_by, old.requested_review_date, old.publish_key,
      old.preview_url, old.deployment_ref, old.source_revision) then
    raise exception 'published_artwork_is_immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'published' and new.status in ('superseded', 'withdrawn')) then
    raise exception 'invalid_version_transition' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Role of a file within a version: the artwork itself, or a website screenshot / supporting PDF.
alter table public.artwork_version_files
  add column file_role text not null default 'artwork' check (file_role in ('artwork', 'screenshot', 'supporting_pdf'));

-- ---------------------------------------------------------------------------
-- Administrator-maintained page list for a website package
-- ---------------------------------------------------------------------------
create table public.website_pages (
  id                uuid primary key default gen_random_uuid(),
  organisation_id   uuid not null,
  proof_package_id  uuid not null,
  title             text not null check (char_length(title) between 1 and 200),
  path              text not null check (char_length(path) <= 500 and path ~ '^/[^\s<>"''`\\]*$'),
  sort_order        integer not null default 0,
  archived_at       timestamptz,
  created_by        uuid default auth.uid() references public.profiles (id),
  created_at        timestamptz not null default now(),
  unique (id, organisation_id),
  unique (proof_package_id, path),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id)
);

-- ---------------------------------------------------------------------------
-- Feedback items: several per submission (page-specific or general)
-- ---------------------------------------------------------------------------
create table public.artwork_feedback_items (
  id                uuid primary key default gen_random_uuid(),
  organisation_id   uuid not null,
  feedback_id       uuid not null,
  website_page_id   uuid,
  page_url          text,
  is_general        boolean not null default false,
  description       text not null check (char_length(description) between 1 and 10000),
  status            public.feedback_status not null default 'submitted',
  status_changed_at timestamptz,
  status_changed_by uuid references public.profiles (id),
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (feedback_id, organisation_id) references public.artwork_feedback (id, organisation_id),
  foreign key (website_page_id, organisation_id) references public.website_pages (id, organisation_id),
  check (page_url is null or private.is_safe_preview_url(page_url)),
  check ((website_page_id is not null)::int + (page_url is not null)::int + is_general::int <= 1)
);
create index on public.artwork_feedback_items (feedback_id);

-- Items are permanent; only their resolution status changes.
create or replace function private.guard_feedback_item()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'feedback_is_permanent' using errcode = '42501'; end if;
  if (to_jsonb(new) - array['status', 'status_changed_at', 'status_changed_by'])
     is distinct from (to_jsonb(old) - array['status', 'status_changed_at', 'status_changed_by']) then
    raise exception 'feedback_is_permanent' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_write before update or delete on public.artwork_feedback_items
  for each row execute function private.guard_feedback_item();

-- A screenshot / attachment may belong to a specific item.
alter table public.artwork_feedback_files
  add column feedback_item_id uuid,
  add constraint artwork_feedback_files_item_fk foreign key (feedback_item_id, organisation_id)
    references public.artwork_feedback_items (id, organisation_id);

-- ---------------------------------------------------------------------------
-- Approvals keep the exact reviewed deployment reference
-- ---------------------------------------------------------------------------
alter table public.artwork_approvals disable trigger artwork_approvals_immutable;  -- column add only (no data change)
alter table public.artwork_approvals
  add column website_preview_url text,
  add column website_deployment_ref text;
alter table public.artwork_approvals enable trigger artwork_approvals_immutable;

insert into public.approval_declarations (version, body, is_current) values
  ('website-client-v1', 'I confirm that I have reviewed the website preview identified above and approve this version for the agreed next stage of development or launch.', false),
  ('website-internal-v1', 'I confirm that I have reviewed the website preview identified above and approve this version on behalf of Red Cherry Marketing & Design.', false);

-- ---------------------------------------------------------------------------
-- Launch readiness — distinct from approval. Configurable checklist.
-- ---------------------------------------------------------------------------
create table public.launch_checklist_templates (
  id          uuid primary key default gen_random_uuid(),
  label       text not null unique check (char_length(label) between 2 and 200),
  sort_order  integer not null default 100,
  is_active   boolean not null default true
);
insert into public.launch_checklist_templates (label, sort_order) values
  ('Content approved', 10), ('Mobile responsiveness checked', 20), ('Navigation and links checked', 30),
  ('Contact forms tested', 40), ('Privacy information in place', 50), ('SEO basics (titles, descriptions, sitemap)', 60),
  ('Domain configuration ready', 70), ('Analytics configured (where applicable)', 80), ('Backups and rollback capability confirmed', 90);

create table public.website_launch_checks (
  id                uuid primary key default gen_random_uuid(),
  organisation_id   uuid not null,
  proof_package_id  uuid not null,
  label             text not null check (char_length(label) between 2 and 200),
  sort_order        integer not null default 100,
  is_done           boolean not null default false,
  notes             text check (char_length(notes) <= 2000),
  done_by           uuid references public.profiles (id),
  done_at           timestamptz,
  unique (proof_package_id, label),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id)
);
create trigger audit after insert or update on public.website_launch_checks for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- Staging credentials: encrypted in Supabase Vault, never in emails or logs.
-- ---------------------------------------------------------------------------
create or replace function public.set_staging_credentials(p_package_id uuid, p_username text, p_password text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_secret text;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found or v_pkg.proof_type <> 'website_preview' then raise exception 'not_a_website_package' using errcode = 'P0001'; end if;
  if coalesce(p_password, '') = '' then raise exception 'password_required' using errcode = 'P0001'; end if;
  v_secret := jsonb_build_object('username', coalesce(p_username, ''), 'password', p_password)::text;
  if v_pkg.staging_credential_secret_id is null then
    update public.proof_packages set staging_credential_secret_id =
      vault.create_secret(v_secret, 'staging-' || p_package_id::text, 'Staging site access for proof package ' || p_package_id::text)
     where id = p_package_id;
  else
    perform vault.update_secret(v_pkg.staging_credential_secret_id, v_secret);
  end if;
  perform private.log_activity('website.staging_credentials_set', 'proof_packages', p_package_id::text,
    v_pkg.organisation_id, v_pkg.project_id, '{}'::jsonb);  -- never the values
end;
$$;

-- Authorised project members (and admins) can reveal the credentials for a
-- website package that has a published review version. Every reveal is audited.
create or replace function public.reveal_staging_credentials(p_package_id uuid)
returns table (username text, password text)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_raw text;
begin
  select * into v_pkg from public.proof_packages where id = p_package_id;
  if not found or v_pkg.proof_type <> 'website_preview' or v_pkg.staging_credential_secret_id is null
     or not (private.is_admin() or (private.can_access_project(v_pkg.project_id) and v_pkg.status <> 'draft')) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select decrypted_secret into v_raw from vault.decrypted_secrets where id = v_pkg.staging_credential_secret_id;
  perform private.log_activity('website.staging_credentials_viewed', 'proof_packages', p_package_id::text,
    v_pkg.organisation_id, v_pkg.project_id, '{}'::jsonb);
  return query select (v_raw::jsonb ->> 'username'), (v_raw::jsonb ->> 'password');
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['website_pages', 'artwork_feedback_items', 'launch_checklist_templates', 'website_launch_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

grant select on public.website_pages to authenticated;
grant insert (organisation_id, proof_package_id, title, path, sort_order), update (title, path, sort_order, archived_at) on public.website_pages to authenticated;
create policy website_pages_select on public.website_pages for select to authenticated using (
  (select private.is_admin()) or exists (
    select 1 from public.proof_packages p where p.id = proof_package_id and p.status <> 'draft' and private.can_access_project(p.project_id))
);
create policy website_pages_admin_insert on public.website_pages for insert to authenticated with check ((select private.is_admin()));
create policy website_pages_admin_update on public.website_pages for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

grant select on public.artwork_feedback_items to authenticated;
create policy feedback_items_select on public.artwork_feedback_items for select to authenticated using (
  exists (select 1 from public.artwork_feedback f where f.id = feedback_id and private.can_access_project(f.project_id))
);

grant select on public.launch_checklist_templates to authenticated;
grant insert (label, sort_order, is_active), update (label, sort_order, is_active) on public.launch_checklist_templates to authenticated;
create policy checklist_templates_admin on public.launch_checklist_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Launch checklist is Red Cherry's internal working list.
grant select on public.website_launch_checks to authenticated;
grant update (is_done, notes) on public.website_launch_checks to authenticated;
create policy launch_checks_admin_select on public.website_launch_checks for select to authenticated using ((select private.is_admin()));
create policy launch_checks_admin_update on public.website_launch_checks for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

revoke execute on function public.set_staging_credentials(uuid, text, text), public.reveal_staging_credentials(uuid) from public, anon;
grant execute on function public.set_staging_credentials(uuid, text, text), public.reveal_staging_credentials(uuid) to authenticated;
