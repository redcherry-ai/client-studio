-- Stage 3 — Milestone 5: approvals (client, recorded client, Red Cherry internal)
-- and website launch readiness.
--
-- Agreed decisions:
--  A  An approval received outside the portal is recorded by an administrator as
--     its own type (client_recorded), attributed to that administrator, naming
--     channel, contact and date. It counts as client sign-off.
--  B  Approving artwork no longer changes the PROJECT status.
--  C  Internal approval needs profiles.can_approve_internally (command line only).
--  D  Internal approval completes a proof only when the project does not
--     require client sign-off; otherwise it is recorded alongside.
--  Default: an open change request on the current version blocks approval until
--  Red Cherry resolves it or publishes a new version.
-- Every approval path locks the proof package first, so approval, feedback and
-- publishing on the same proof are strictly serialised.

-- ---------------------------------------------------------------------------
-- Declarations: one current wording per kind
-- ---------------------------------------------------------------------------
alter table public.approval_declarations add column kind text;
update public.approval_declarations set kind = case
  when version in ('v1', 'client-v2') then 'client'
  when version = 'internal-v1' then 'internal'
  when version = 'website-client-v1' then 'website_client'
  when version = 'website-internal-v1' then 'website_internal'
  when version = 'recorded-v1' then 'recorded'
  else 'client' end;
alter table public.approval_declarations
  alter column kind set not null,
  add constraint approval_declarations_kind_check check (kind in ('client', 'internal', 'website_client', 'website_internal', 'recorded'));
drop index public.approval_declarations_one_current;
create unique index approval_declarations_one_current_per_kind on public.approval_declarations (kind) where is_current;
update public.approval_declarations set is_current = (version in ('client-v2', 'internal-v1', 'website-client-v1', 'website-internal-v1', 'recorded-v1'));

-- ---------------------------------------------------------------------------
-- Shared preconditions. Locks the package (then the version) and returns them.
-- ---------------------------------------------------------------------------
create or replace function private.lock_for_approval(
  p_version_id uuid, out o_ver public.artwork_versions, out o_pkg public.proof_packages, out o_project public.projects
)
language plpgsql security definer
set search_path = ''
as $$
declare v_pkg_id uuid;
begin
  select proof_package_id into v_pkg_id from public.artwork_versions where id = p_version_id;
  if v_pkg_id is null then raise exception 'approval_version_not_current' using errcode = 'P0001'; end if;
  select * into o_pkg from public.proof_packages where id = v_pkg_id for update;
  select * into o_ver from public.artwork_versions where id = p_version_id for update;
  select * into o_project from public.projects where id = o_ver.project_id;
end;
$$;

create or replace function private.check_approvable(p_ver public.artwork_versions, p_pkg public.proof_packages, p_project public.projects)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_ver.status <> 'published' or p_pkg.current_version_id is distinct from p_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  if p_project.status in ('archived', 'completed', 'declined') or p_pkg.status = 'archived' then
    raise exception 'approval_project_closed' using errcode = 'P0001';
  end if;
  if p_pkg.proof_type = 'artwork' then
    if not exists (select 1 from public.artwork_version_files where artwork_version_id = p_ver.id) then
      raise exception 'approval_version_has_no_files' using errcode = 'P0001';
    end if;
  elsif p_ver.preview_url is null or p_ver.deployment_ref is null then
    raise exception 'approval_preview_missing' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
              where vf.artwork_version_id = p_ver.id and (f.status <> 'available' or f.scan_status <> 'clean')) then
    raise exception 'approval_file_not_released' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.artwork_feedback
              where artwork_version_id = p_ver.id and kind = 'change_request' and status in ('submitted', 'acknowledged', 'in_progress')) then
    raise exception 'approval_blocked_by_change_request' using errcode = 'P0001',
      hint = 'Resolve the open change requests or publish a new version first.';
  end if;
end;
$$;

-- Approved files, statuses, audit and notifications for a new approval record.
create or replace function private.finish_approval(p_appr public.artwork_approvals, p_ver public.artwork_versions,
                                                   p_pkg public.proof_packages, p_project public.projects)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_completes boolean := p_appr.approval_type in ('client', 'client_recorded') or not p_project.client_signoff_required;
  v_payload jsonb;
begin
  insert into public.artwork_approval_files (approval_id, organisation_id, file_id, original_filename, size_bytes, sha256)
  select p_appr.id, p_appr.organisation_id, vf.file_id, coalesce(vf.original_filename, f.original_filename), coalesce(vf.size_bytes, f.size_bytes), coalesce(vf.sha256, f.sha256)
    from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
   where vf.artwork_version_id = p_ver.id;

  if v_completes then
    update public.artwork_versions set review_status = 'approved' where id = p_ver.id;
    update public.proof_packages set status = 'approved' where id = p_pkg.id;
    -- Comments still open on an approved version are settled with it.
    update public.artwork_feedback set status = 'resolved', status_changed_at = now(), status_changed_by = auth.uid()
     where artwork_version_id = p_ver.id and status in ('submitted', 'acknowledged', 'in_progress');
  end if;
  -- Decision B: the project status is NOT changed.

  v_payload := jsonb_build_object(
    'approval_id', p_appr.id, 'approval_type', p_appr.approval_type, 'project_id', p_project.id, 'project_title', p_project.title,
    'project_reference', p_project.reference, 'proof_package_id', p_pkg.id, 'package_title', p_pkg.title, 'proof_type', p_pkg.proof_type,
    'version_number', p_ver.version_number, 'completes', v_completes);
  perform private.log_activity(
    case p_appr.approval_type when 'client' then 'artwork.approved' when 'client_recorded' then 'artwork.approval_recorded' else 'artwork.internal_approval' end,
    'artwork_approvals', p_appr.id::text, p_appr.organisation_id, p_appr.project_id,
    (v_payload - 'project_title' - 'project_reference') ||
      case when p_appr.approval_type = 'client_recorded'
           then jsonb_build_object('channel', p_appr.channel, 'client_contact_name', p_appr.client_contact_name, 'received_at', p_appr.received_at)
           else '{}'::jsonb end,
    v_completes or p_appr.approval_type <> 'internal');

  if p_appr.approval_type = 'client' then
    perform private.notify_admins('artwork.approved', 'admin_artwork_approved', p_appr.organisation_id, p_appr.project_id,
      v_payload || jsonb_build_object('approver_name', (select coalesce(full_name, email) from public.profiles where id = p_appr.approver_id)),
      'approval:' || p_appr.id::text);
  end if;
  if v_completes then
    perform private.notify_project_clients(p_project.id, 'artwork.approved', 'client_approval_confirmed',
      v_payload || jsonb_build_object('recorded', p_appr.approval_type = 'client_recorded', 'internal', p_appr.approval_type = 'internal'),
      'approved:' || p_appr.id::text);
  end if;
end;
$$;
revoke execute on function private.lock_for_approval(uuid), private.check_approvable(public.artwork_versions, public.proof_packages, public.projects),
  private.finish_approval(public.artwork_approvals, public.artwork_versions, public.proof_packages, public.projects) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Client approval in the portal (designated approvers only)
-- ---------------------------------------------------------------------------
create or replace function public.approve_artwork(
  p_artwork_version_id uuid, p_declaration_version text, p_confirmed boolean, p_idempotency_key uuid
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects; v_lock record;
  v_decl public.approval_declarations;
  v_permission uuid;
  v_result public.artwork_approvals;
begin
  if v_uid is null or not private.session_ok() or private.is_admin() then raise exception 'approval_not_authorised' using errcode = '42501'; end if;
  if p_confirmed is distinct from true then raise exception 'approval_not_confirmed' using errcode = 'P0001'; end if;
  if p_idempotency_key is null then raise exception 'approval_idempotency_key_required' using errcode = 'P0001'; end if;

  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.approver_id = v_uid and v_existing.artwork_version_id = p_artwork_version_id then return v_existing; end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.artwork_versions v where v.id = p_artwork_version_id and private.can_access_project(v.project_id)) then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;

  select * into v_lock from private.lock_for_approval(p_artwork_version_id);
  v_ver := v_lock.o_ver; v_pkg := v_lock.o_pkg; v_project := v_lock.o_project;
  if v_ver.status <> 'published' or v_pkg.current_version_id is distinct from v_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  -- A simultaneous retry may have completed while we waited.
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  -- Already signed off (by anyone, simultaneously or recorded): the record stands; no second state change.
  select * into v_existing from public.artwork_approvals where artwork_version_id = v_ver.id and approval_type in ('client', 'client_recorded');
  if found then return v_existing; end if;

  v_permission := private.active_approval_permission_for_version(v_ver.id, v_uid);
  if v_permission is null then raise exception 'approval_not_authorised' using errcode = '42501'; end if;
  perform private.check_approvable(v_ver, v_pkg, v_project);

  select * into v_decl from public.approval_declarations
   where version = p_declaration_version and is_current and kind = case when v_pkg.proof_type = 'website_preview' then 'website_client' else 'client' end;
  if not found then raise exception 'approval_declaration_outdated' using errcode = 'P0001'; end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, permission_id, declaration_version, declaration_text, project_title,
    version_number, artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation,
    website_preview_url, website_deployment_ref
  ) values (
    v_ver.organisation_id, v_ver.project_id, v_ver.id, v_uid, v_permission, v_decl.version, v_decl.body, v_project.title,
    v_ver.version_number,
    coalesce((select string_agg(coalesce(vf.original_filename, f.original_filename), ', ' order by vf.sort_order, f.original_filename) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id),
             v_pkg.title),
    (select coalesce(vf.sha256, f.sha256) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id order by vf.sort_order, f.original_filename limit 1),
    p_idempotency_key, 'client', 'designated_client_approver', jsonb_build_object('confirmed', true, 'at', now()),
    v_ver.preview_url, v_ver.deployment_ref
  ) returning * into v_result;
  perform private.finish_approval(v_result, v_ver, v_pkg, v_project);
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Client approval received outside the portal, recorded by Red Cherry (A)
-- ---------------------------------------------------------------------------
create or replace function public.record_artwork_approval(
  p_artwork_version_id uuid, p_channel public.approval_channel, p_client_contact_name text, p_received_at timestamptz,
  p_evidence_notes text, p_idempotency_key uuid, p_client_contact_user_id uuid default null
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects; v_lock record;
  v_decl public.approval_declarations;
  v_name text := nullif(btrim(p_client_contact_name), '');
  v_result public.artwork_approvals;
begin
  if not private.is_admin() then raise exception 'approval_not_authorised' using errcode = '42501'; end if;
  if p_channel is null or p_channel = 'portal' then raise exception 'approval_channel_required' using errcode = 'P0001'; end if;
  if v_name is null or char_length(v_name) < 2 then raise exception 'approval_contact_required' using errcode = 'P0001'; end if;
  if p_received_at is null or p_received_at > now() + interval '5 minutes' then raise exception 'approval_received_at_invalid' using errcode = 'P0001'; end if;
  if p_idempotency_key is null then raise exception 'approval_idempotency_key_required' using errcode = 'P0001'; end if;

  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.recorded_by = v_uid and v_existing.artwork_version_id = p_artwork_version_id then return v_existing; end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;

  select * into v_lock from private.lock_for_approval(p_artwork_version_id);
  v_ver := v_lock.o_ver; v_pkg := v_lock.o_pkg; v_project := v_lock.o_project;
  if v_ver.status <> 'published' or v_pkg.current_version_id is distinct from v_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  if p_received_at < v_ver.published_at - interval '5 minutes' then raise exception 'approval_received_before_publication' using errcode = 'P0001'; end if;
  if p_client_contact_user_id is not null and not exists (
    select 1 from public.organisation_memberships m where m.organisation_id = v_ver.organisation_id and m.user_id = p_client_contact_user_id) then
    raise exception 'approval_contact_not_in_organisation' using errcode = 'P0001';
  end if;
  select * into v_existing from public.artwork_approvals where artwork_version_id = v_ver.id and approval_type in ('client', 'client_recorded');
  if found then return v_existing; end if;
  perform private.check_approvable(v_ver, v_pkg, v_project);
  select * into v_decl from public.approval_declarations where kind = 'recorded' and is_current;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, channel, recorded_by, client_contact_name, client_contact_user_id, received_at,
    evidence_notes, declaration_version, declaration_text, project_title, version_number, artwork_filename, artwork_sha256,
    idempotency_key, approval_type, approver_role, confirmation, website_preview_url, website_deployment_ref
  ) values (
    v_ver.organisation_id, v_ver.project_id, v_ver.id, p_channel, v_uid, v_name, p_client_contact_user_id, p_received_at,
    left(nullif(btrim(p_evidence_notes), ''), 5000), v_decl.version, v_decl.body, v_project.title, v_ver.version_number,
    coalesce((select string_agg(coalesce(vf.original_filename, f.original_filename), ', ' order by vf.sort_order, f.original_filename) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id), v_pkg.title),
    (select coalesce(vf.sha256, f.sha256) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id order by vf.sort_order, f.original_filename limit 1),
    p_idempotency_key, 'client_recorded', 'red_cherry_administrator', jsonb_build_object('confirmed', true, 'at', now(), 'recorded_by', v_uid),
    v_ver.preview_url, v_ver.deployment_ref
  ) returning * into v_result;
  perform private.finish_approval(v_result, v_ver, v_pkg, v_project);
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Red Cherry internal approval (C, D) — never a client approval
-- ---------------------------------------------------------------------------
create or replace function public.approve_internally(
  p_artwork_version_id uuid, p_declaration_version text, p_confirmed boolean, p_idempotency_key uuid
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects; v_lock record;
  v_decl public.approval_declarations;
  v_result public.artwork_approvals;
begin
  if not private.is_admin() or not exists (select 1 from public.profiles where id = v_uid and can_approve_internally and status = 'active') then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true then raise exception 'approval_not_confirmed' using errcode = 'P0001'; end if;
  if p_idempotency_key is null then raise exception 'approval_idempotency_key_required' using errcode = 'P0001'; end if;
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.approver_id = v_uid and v_existing.artwork_version_id = p_artwork_version_id then return v_existing; end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;

  select * into v_lock from private.lock_for_approval(p_artwork_version_id);
  v_ver := v_lock.o_ver; v_pkg := v_lock.o_pkg; v_project := v_lock.o_project;
  if v_ver.status <> 'published' or v_pkg.current_version_id is distinct from v_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  select * into v_existing from public.artwork_approvals where artwork_version_id = v_ver.id and approval_type = 'internal';
  if found then return v_existing; end if;
  perform private.check_approvable(v_ver, v_pkg, v_project);
  select * into v_decl from public.approval_declarations
   where version = p_declaration_version and is_current and kind = case when v_pkg.proof_type = 'website_preview' then 'website_internal' else 'internal' end;
  if not found then raise exception 'approval_declaration_outdated' using errcode = 'P0001'; end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation, website_preview_url, website_deployment_ref
  ) values (
    v_ver.organisation_id, v_ver.project_id, v_ver.id, v_uid, v_decl.version, v_decl.body, v_project.title, v_ver.version_number,
    coalesce((select string_agg(coalesce(vf.original_filename, f.original_filename), ', ' order by vf.sort_order, f.original_filename) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id), v_pkg.title),
    (select coalesce(vf.sha256, f.sha256) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id order by vf.sort_order, f.original_filename limit 1),
    p_idempotency_key, 'internal', 'red_cherry_administrator', jsonb_build_object('confirmed', true, 'at', now()),
    v_ver.preview_url, v_ver.deployment_ref
  ) returning * into v_result;
  perform private.finish_approval(v_result, v_ver, v_pkg, v_project);
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Website launch readiness (separate from approval)
-- ---------------------------------------------------------------------------
create or replace function public.set_launch_check(p_check_id uuid, p_done boolean, p_notes text default null)
returns public.website_launch_checks
language plpgsql security definer
set search_path = ''
as $$
declare v_check public.website_launch_checks;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.website_launch_checks
     set is_done = p_done, notes = coalesce(left(nullif(btrim(p_notes), ''), 2000), notes),
         done_by = case when p_done then auth.uid() end, done_at = case when p_done then now() end
   where id = p_check_id returning * into v_check;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v_check;
end;
$$;

create or replace function public.set_launch_status(p_package_id uuid, p_status public.website_launch_status, p_live_url text default null)
returns public.proof_packages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_url text := nullif(btrim(coalesce(p_live_url, '')), '');
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found or v_pkg.proof_type <> 'website_preview' then raise exception 'not_a_website_package' using errcode = 'P0001'; end if;
  if v_pkg.launch_status = p_status then return v_pkg; end if;
  if v_pkg.launch_status = 'launched' then raise exception 'already_launched' using errcode = 'P0001'; end if;

  if p_status = 'ready_for_launch' then
    if v_pkg.status <> 'approved' then raise exception 'website_not_approved' using errcode = 'P0001'; end if;
    if exists (select 1 from public.website_launch_checks where proof_package_id = v_pkg.id and not is_done) then
      raise exception 'launch_checklist_incomplete' using errcode = 'P0001';
    end if;
    update public.proof_packages set launch_status = 'ready_for_launch', ready_for_launch_at = now(), ready_for_launch_by = auth.uid()
     where id = v_pkg.id returning * into v_pkg;
  elsif p_status = 'launched' then
    if v_pkg.launch_status <> 'ready_for_launch' then raise exception 'not_ready_for_launch' using errcode = 'P0001'; end if;
    if v_url is null or not private.is_safe_preview_url(v_url) then raise exception 'unsafe_live_url' using errcode = '22023'; end if;
    update public.proof_packages set launch_status = 'launched', launched_at = now(), launched_by = auth.uid(), live_url = v_url
     where id = v_pkg.id returning * into v_pkg;
    perform private.notify_project_clients(v_pkg.project_id, 'website.launched', 'client_website_launched',
      jsonb_build_object('project_id', v_pkg.project_id, 'project_title', (select title from public.projects where id = v_pkg.project_id),
                         'proof_package_id', v_pkg.id, 'package_title', v_pkg.title, 'live_url', v_url),
      'launched:' || v_pkg.id::text);
  else  -- back to not ready
    update public.proof_packages set launch_status = 'not_ready', ready_for_launch_at = null, ready_for_launch_by = null
     where id = v_pkg.id returning * into v_pkg;
  end if;
  perform private.log_activity('website.launch_status', 'proof_packages', v_pkg.id::text, v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('to', p_status, 'package_title', v_pkg.title, 'live_url', v_url), p_status = 'launched');
  return v_pkg;
end;
$$;

-- Checklist rows change only through set_launch_check (it records who and when).
revoke update on public.website_launch_checks from authenticated;

revoke execute on function public.approve_internally(uuid, text, boolean, uuid),
  public.set_launch_check(uuid, boolean, text), public.set_launch_status(uuid, public.website_launch_status, text) from public, anon;
grant execute on function public.approve_internally(uuid, text, boolean, uuid),
  public.set_launch_check(uuid, boolean, text), public.set_launch_status(uuid, public.website_launch_status, text) to authenticated;
