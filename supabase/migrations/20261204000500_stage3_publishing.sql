-- Stage 3 — Milestone 2: administrator publishing.
--
-- Proof packages (artwork or website preview) are created by Red Cherry
-- administrators. Each package has at most one DRAFT version at a time; files
-- are attached to the draft, then publish_artwork_version() publishes it in
-- one transaction:
--   * the package row is locked, so publishes are strictly sequential and the
--     version number is always max + 1 within the package;
--   * the idempotency key makes retries return the same version, never a new one;
--   * every file must have passed the security scan;
--   * file name / size / SHA-256 are snapshotted before the version freezes;
--   * the previous current version is superseded, its open feedback marked
--     superseded (kept in history);
--   * the client is told (durable outbox) — the record never depends on email.

-- One draft per package.
-- Origin of an https URL, ignoring path, query and fragment.
create or replace function private.url_origin(p_url text)
returns text
language sql immutable
set search_path = ''
as $$ select lower('https://' || split_part(split_part(split_part(substr(p_url, 9), '/', 1), '?', 1), '#', 1)); $$;

create unique index artwork_versions_one_draft_per_package on public.artwork_versions (proof_package_id) where status = 'draft';

-- ---------------------------------------------------------------------------
-- Create a proof package
-- ---------------------------------------------------------------------------
create or replace function public.create_proof_package(
  p_project_id uuid,
  p_title text,
  p_description text default null,
  p_proof_type public.proof_type default 'artwork',
  p_website_name text default null,
  p_staging_origin text default null
) returns public.proof_packages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_project public.projects;
  v_pkg public.proof_packages;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_project from public.projects where id = p_project_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;
  if p_proof_type = 'website_preview' and p_staging_origin is not null and not private.is_safe_preview_url(p_staging_origin) then
    raise exception 'unsafe_preview_url' using errcode = '22023';
  end if;

  insert into public.proof_packages (organisation_id, project_id, title, description, proof_type, website_name, staging_origin)
  values (v_project.organisation_id, v_project.id, btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''), p_proof_type,
          case when p_proof_type = 'website_preview' then nullif(btrim(coalesce(p_website_name, '')), '') end,
          case when p_proof_type = 'website_preview' then private.url_origin(nullif(btrim(coalesce(p_staging_origin, '')), '')) end)
  returning * into v_pkg;

  if p_proof_type = 'website_preview' then
    insert into public.website_launch_checks (organisation_id, proof_package_id, label, sort_order)
    select v_pkg.organisation_id, v_pkg.id, t.label, t.sort_order from public.launch_checklist_templates t where t.is_active;
  end if;
  return v_pkg;
end;
$$;

-- ---------------------------------------------------------------------------
-- Create / update the package's draft version
-- ---------------------------------------------------------------------------
create or replace function public.save_draft_version(
  p_package_id uuid,
  p_notes text default null,
  p_requested_review_date date default null,
  p_preview_url text default null,
  p_deployment_ref text default null,
  p_source_revision text default null
) returns public.artwork_versions
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_ver public.artwork_versions;
  v_url text := nullif(btrim(coalesce(p_preview_url, '')), '');
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_pkg.status = 'archived' then raise exception 'package_archived' using errcode = 'P0001'; end if;
  if v_pkg.proof_type = 'artwork' and (v_url is not null or p_deployment_ref is not null or p_source_revision is not null) then
    raise exception 'website_fields_on_artwork' using errcode = '22023';
  end if;
  if v_url is not null and not private.is_safe_preview_url(v_url) then
    raise exception 'unsafe_preview_url' using errcode = '22023';
  end if;
  if v_url is not null and v_pkg.staging_origin is not null and private.url_origin(v_url) <> v_pkg.staging_origin then
    raise exception 'preview_url_outside_staging_site' using errcode = '22023';
  end if;

  update public.artwork_versions
     set notes = nullif(btrim(coalesce(p_notes, '')), ''),
         requested_review_date = p_requested_review_date,
         preview_url = v_url,
         deployment_ref = nullif(btrim(coalesce(p_deployment_ref, '')), ''),
         source_revision = nullif(btrim(coalesce(p_source_revision, '')), '')
   where proof_package_id = p_package_id and status = 'draft'
  returning * into v_ver;
  if not found then
    insert into public.artwork_versions (organisation_id, project_id, proof_package_id, status, notes, requested_review_date,
                                         preview_url, deployment_ref, source_revision, created_by)
    values (v_pkg.organisation_id, v_pkg.project_id, v_pkg.id, 'draft', nullif(btrim(coalesce(p_notes, '')), ''), p_requested_review_date,
            v_url, nullif(btrim(coalesce(p_deployment_ref, '')), ''), nullif(btrim(coalesce(p_source_revision, '')), ''), auth.uid())
    returning * into v_ver;
  end if;
  return v_ver;
end;
$$;

-- ---------------------------------------------------------------------------
-- Draft files
-- ---------------------------------------------------------------------------
create or replace function public.add_version_file(p_version_id uuid, p_file_id uuid, p_role text default 'artwork')
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ver public.artwork_versions;
  v_pkg public.proof_packages;
  v_file public.project_files;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_ver from public.artwork_versions where id = p_version_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_ver.status <> 'draft' then raise exception 'published_artwork_is_immutable' using errcode = '42501'; end if;
  select * into v_pkg from public.proof_packages where id = v_ver.proof_package_id;
  select * into v_file from public.project_files where id = p_file_id;
  if not found or v_file.project_id is distinct from v_ver.project_id then
    raise exception 'file_not_in_project' using errcode = '42501';
  end if;
  if v_file.category <> 'proof' then raise exception 'not_a_proof_file' using errcode = '22023'; end if;
  if v_file.status in ('rejected', 'deleted') then raise exception 'file_not_available' using errcode = 'P0001'; end if;
  if p_role not in ('artwork', 'screenshot', 'supporting_pdf') then raise exception 'invalid_file_role' using errcode = '22023'; end if;
  if p_role = 'screenshot' and v_pkg.proof_type <> 'website_preview' then raise exception 'invalid_file_role' using errcode = '22023'; end if;

  insert into public.artwork_version_files (artwork_version_id, organisation_id, file_id, file_role, sort_order, original_filename, size_bytes)
  values (v_ver.id, v_ver.organisation_id, v_file.id, p_role,
          (select coalesce(max(sort_order), 0) + 1 from public.artwork_version_files where artwork_version_id = v_ver.id),
          v_file.original_filename, v_file.size_bytes)
  on conflict (artwork_version_id, file_id) do update set file_role = excluded.file_role;
end;
$$;

create or replace function public.remove_version_file(p_version_id uuid, p_file_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  -- guard_version_files refuses this for anything but a draft.
  delete from public.artwork_version_files where artwork_version_id = p_version_id and file_id = p_file_id;
end;
$$;

create or replace function public.discard_draft_version(p_version_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_ver public.artwork_versions;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_ver from public.artwork_versions where id = p_version_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_ver.status <> 'draft' then raise exception 'published_artwork_is_immutable' using errcode = '42501'; end if;
  delete from public.artwork_version_files where artwork_version_id = p_version_id;
  delete from public.artwork_versions where id = p_version_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Publish
-- ---------------------------------------------------------------------------
create or replace function public.publish_artwork_version(p_version_id uuid, p_idempotency_key uuid)
returns public.artwork_versions
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ver public.artwork_versions;
  v_pkg public.proof_packages;
  v_project public.projects;
  v_prev uuid;
  v_number integer;
  v_payload jsonb;
  v_has_reviewers boolean;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;

  -- A retry of a publish that already happened returns the same version.
  select * into v_ver from public.artwork_versions where publish_key = p_idempotency_key;
  if found then
    if v_ver.id <> p_version_id then raise exception 'idempotency_key_reused' using errcode = '22023'; end if;
    return v_ver;
  end if;

  select proof_package_id into v_pkg.id from public.artwork_versions where id = p_version_id;
  if v_pkg.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Serialise every publish of this package.
  select * into v_pkg from public.proof_packages where id = v_pkg.id for update;
  select * into v_ver from public.artwork_versions where id = p_version_id for update;
  if v_ver.status <> 'draft' then
    if v_ver.publish_key = p_idempotency_key then return v_ver; end if;
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if v_pkg.status = 'archived' then raise exception 'package_archived' using errcode = 'P0001'; end if;
  select * into v_project from public.projects where id = v_pkg.project_id;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;

  -- Content checks.
  if v_pkg.proof_type = 'artwork' then
    if not exists (select 1 from public.artwork_version_files where artwork_version_id = v_ver.id and file_role = 'artwork') then
      raise exception 'no_artwork_files' using errcode = 'P0001';
    end if;
  else
    if v_ver.preview_url is null or v_ver.deployment_ref is null then
      raise exception 'preview_url_and_deployment_required' using errcode = 'P0001';
    end if;
  end if;
  if exists (
    select 1 from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
     where vf.artwork_version_id = v_ver.id and (f.status <> 'available' or f.scan_status <> 'clean')
  ) then
    raise exception 'files_not_ready' using errcode = 'P0001',
      hint = 'Every file must finish its security check before publishing.';
  end if;

  -- Snapshot the exact files (the version freezes once published).
  update public.artwork_version_files vf
     set original_filename = f.original_filename, size_bytes = f.size_bytes, sha256 = f.sha256
    from public.project_files f
   where f.id = vf.file_id and vf.artwork_version_id = v_ver.id;
  update public.project_files f
     set client_visible = true, visibility_changed_by = auth.uid(), visibility_changed_at = now()
    from public.artwork_version_files vf
   where vf.file_id = f.id and vf.artwork_version_id = v_ver.id and not f.client_visible;

  -- Supersede the current version and its open feedback.
  select id into v_prev from public.artwork_versions where proof_package_id = v_pkg.id and status = 'published' for update;
  if v_prev is not null then
    update public.artwork_versions set status = 'superseded', superseded_at = now() where id = v_prev;
    update public.artwork_feedback
       set status = 'superseded', status_changed_at = now(), status_changed_by = auth.uid()
     where proof_package_id = v_pkg.id and status in ('submitted', 'acknowledged', 'in_progress');
  end if;

  select coalesce(max(version_number), 0) + 1 into v_number from public.artwork_versions where proof_package_id = v_pkg.id;
  update public.artwork_versions
     set status = 'published', version_number = v_number, published_at = now(), published_by = auth.uid(),
         review_status = 'awaiting_review', publish_key = p_idempotency_key
   where id = v_ver.id
  returning * into v_ver;
  update public.proof_packages set status = 'awaiting_client_review', current_version_id = v_ver.id where id = v_pkg.id;

  v_payload := jsonb_build_object(
    'project_id', v_project.id, 'project_title', v_project.title, 'project_reference', v_project.reference,
    'proof_package_id', v_pkg.id, 'package_title', v_pkg.title, 'proof_type', v_pkg.proof_type,
    'version_number', v_number, 'requested_review_date', v_ver.requested_review_date);
  perform private.log_activity('proof.published', 'artwork_versions', v_ver.id::text, v_pkg.organisation_id, v_project.id,
    v_payload - 'project_title' - 'project_reference', true);

  -- Notify the intended reviewers (default: everyone with access to the project).
  select exists (select 1 from public.proof_package_reviewers where proof_package_id = v_pkg.id) into v_has_reviewers;
  if v_has_reviewers then
    perform private.notify_user(r.user_id, 'proof.published',
              case when v_number = 1 then 'client_proof_ready' else 'client_proof_revised' end,
              v_pkg.organisation_id, v_project.id, v_payload, 'proof.published:' || v_ver.id::text || ':' || r.user_id::text)
       from public.proof_package_reviewers r
       join public.organisation_memberships m on m.organisation_id = r.organisation_id and m.user_id = r.user_id and m.status = 'active'
      where r.proof_package_id = v_pkg.id
        and (m.role = 'client_manager' or exists (select 1 from public.project_memberships pm where pm.project_id = v_project.id and pm.user_id = r.user_id));
  else
    perform private.notify_project_clients(v_project.id, 'proof.published',
              case when v_number = 1 then 'client_proof_ready' else 'client_proof_revised' end,
              v_payload, 'proof.published:' || v_ver.id::text);
  end if;
  return v_ver;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function
  public.create_proof_package(uuid, text, text, public.proof_type, text, text),
  public.save_draft_version(uuid, text, date, text, text, text),
  public.add_version_file(uuid, uuid, text),
  public.remove_version_file(uuid, uuid),
  public.discard_draft_version(uuid),
  public.publish_artwork_version(uuid, uuid)
  from public, anon;
grant execute on function
  public.create_proof_package(uuid, text, text, public.proof_type, text, text),
  public.save_draft_version(uuid, text, date, text, text, text),
  public.add_version_file(uuid, uuid, text),
  public.remove_version_file(uuid, uuid),
  public.discard_draft_version(uuid),
  public.publish_artwork_version(uuid, uuid)
  to authenticated;

-- Packages are now created only through create_proof_package() (launch checklist seeding, URL normalisation).
drop policy proof_packages_admin_insert on public.proof_packages;
revoke insert on public.proof_packages from authenticated;
