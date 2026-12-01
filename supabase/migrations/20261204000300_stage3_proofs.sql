-- =============================================================================
-- Migration 016 — Stage 3 Milestone 1: proof packages, versions, version files,
-- feedback structure, package-scoped approval permissions, approval types.
--
-- Existing proofs are back-filled into one "Artwork" package per project.
-- artwork_approvals is append-only; its one-off back-fill temporarily disables
-- the immutability trigger INSIDE this migration transaction only.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Authority flags and project setting
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column can_approve_internally boolean not null default false,
  add constraint profiles_internal_approver_is_admin check (not can_approve_internally or is_admin);
comment on column public.profiles.can_approve_internally is
  'Authorised to give Red Cherry internal artwork approval. Command line only (scripts/create-admin.mjs --internal-approver).';

alter table public.projects add column client_signoff_required boolean not null default true;
comment on column public.projects.client_signoff_required is
  'When true (default) only a client approval completes a proof package; Red Cherry internal approval is recorded separately.';
grant insert (client_signoff_required), update (client_signoff_required) on public.projects to authenticated;

-- ---------------------------------------------------------------------------
-- Proof packages
-- ---------------------------------------------------------------------------
create table public.proof_packages (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null,
  project_id          uuid not null,
  title               text not null check (char_length(title) between 2 and 200),
  description         text check (char_length(description) <= 5000),
  status              public.proof_status not null default 'draft',
  current_version_id  uuid,
  created_by          uuid not null default auth.uid() references public.profiles (id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, organisation_id),
  unique (id, project_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id)
);
create index on public.proof_packages (project_id);
create trigger touch before update on public.proof_packages for each row execute function private.touch_updated_at();
create trigger audit after insert or update on public.proof_packages for each row execute function private.audit_row();

-- Intended review recipients (empty = everyone with access to the project).
create table public.proof_package_reviewers (
  proof_package_id  uuid not null,
  organisation_id   uuid not null,
  user_id           uuid not null,
  added_by          uuid default auth.uid() references public.profiles (id),
  created_at        timestamptz not null default now(),
  primary key (proof_package_id, user_id),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id) on delete cascade,
  foreign key (organisation_id, user_id) references public.organisation_memberships (organisation_id, user_id) on delete cascade,
  foreign key (user_id) references public.profiles (id)
);
create trigger audit after insert or delete on public.proof_package_reviewers for each row execute function private.audit_row();

-- Back-fill: one "Artwork" package per project that already has versions.
insert into public.proof_packages (organisation_id, project_id, title, status, created_by, created_at)
select v.organisation_id, v.project_id, 'Artwork', 'draft', (array_agg(v.created_by order by v.created_at))[1], min(v.created_at)
  from public.artwork_versions v group by v.organisation_id, v.project_id;

-- ---------------------------------------------------------------------------
-- Artwork versions → belong to a package; numbered on publication
-- ---------------------------------------------------------------------------
alter table public.artwork_versions
  add column proof_package_id uuid,
  add column review_status public.version_review_status not null default 'not_published',
  add column requested_review_date date,
  add column publish_key uuid unique;

update public.artwork_versions v set proof_package_id = p.id
  from public.proof_packages p where p.project_id = v.project_id;
update public.artwork_versions v
   set review_status = case
     when exists (select 1 from public.artwork_approvals a where a.artwork_version_id = v.id) then 'approved'::public.version_review_status
     when v.status in ('published', 'superseded') then 'awaiting_review'::public.version_review_status
     else 'not_published'::public.version_review_status end;

alter table public.artwork_versions
  alter column proof_package_id set not null,
  alter column version_number drop not null,
  alter column file_id drop not null,          -- superseded by artwork_version_files (kept for history)
  add constraint artwork_versions_package_org_fk foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id),
  add constraint artwork_versions_package_project_fk foreign key (proof_package_id, project_id) references public.proof_packages (id, project_id),
  add constraint artwork_versions_numbered_when_published check (status = 'draft' or version_number is not null),
  add constraint artwork_versions_id_package_key unique (id, proof_package_id);
alter table public.artwork_versions drop constraint artwork_versions_project_id_version_number_key;
alter table public.artwork_versions add constraint artwork_versions_package_number_key unique (proof_package_id, version_number);
drop index public.artwork_versions_one_published;
create unique index artwork_versions_one_current_per_package on public.artwork_versions (proof_package_id) where status = 'published';

alter table public.proof_packages
  add constraint proof_packages_current_version_fk
  foreign key (current_version_id, id) references public.artwork_versions (id, proof_package_id);

update public.proof_packages p
   set current_version_id = v.id,
       status = case when v.review_status = 'approved' then 'approved'::public.proof_status else 'awaiting_client_review'::public.proof_status end
  from public.artwork_versions v
 where v.proof_package_id = p.id and v.status = 'published';

-- ---------------------------------------------------------------------------
-- Version files: several files per version, snapshot of name/size/checksum.
-- ---------------------------------------------------------------------------
create table public.artwork_version_files (
  artwork_version_id  uuid not null,
  organisation_id     uuid not null,
  file_id             uuid not null,
  sort_order          integer not null default 0,
  original_filename   text,
  size_bytes          bigint,
  sha256              text,
  added_by            uuid default auth.uid() references public.profiles (id),
  added_at            timestamptz not null default now(),
  primary key (artwork_version_id, file_id),
  foreign key (artwork_version_id, organisation_id) references public.artwork_versions (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
insert into public.artwork_version_files (artwork_version_id, organisation_id, file_id, original_filename, size_bytes, sha256, added_by, added_at)
select v.id, v.organisation_id, f.id, f.original_filename, f.size_bytes, f.sha256, v.created_by, v.created_at
  from public.artwork_versions v join public.project_files f on f.id = v.file_id;

-- Files of a published (or superseded / withdrawn) version are frozen for everyone.
create or replace function private.guard_version_files()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_status public.artwork_version_status;
begin
  select status into v_status from public.artwork_versions where id = coalesce(new.artwork_version_id, old.artwork_version_id);
  if v_status is distinct from 'draft' then
    raise exception 'published_artwork_is_immutable' using errcode = '42501',
      hint = 'Create a new version instead of changing a published one.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger guard_write before insert or update or delete on public.artwork_version_files
  for each row execute function private.guard_version_files();

-- A version, once published, only moves forward: published → superseded /
-- withdrawn, plus review-status changes. Nothing else about it can change.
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
      new.created_by, new.created_at, new.published_at, new.published_by, new.requested_review_date, new.publish_key)
     is distinct from
     (old.proof_package_id, old.organisation_id, old.project_id, old.version_number, old.file_id, old.notes,
      old.created_by, old.created_at, old.published_at, old.published_by, old.requested_review_date, old.publish_key) then
    raise exception 'published_artwork_is_immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'published' and new.status in ('superseded', 'withdrawn')) then
    raise exception 'invalid_version_transition' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_write before update or delete on public.artwork_versions
  for each row execute function private.guard_artwork_version();

-- ---------------------------------------------------------------------------
-- Feedback: package link, status, attachments, amendment trail
-- ---------------------------------------------------------------------------
alter table public.artwork_feedback
  add column proof_package_id uuid,
  add column status public.feedback_status not null default 'submitted',
  add column status_changed_at timestamptz,
  add column status_changed_by uuid references public.profiles (id);
update public.artwork_feedback f set proof_package_id = v.proof_package_id from public.artwork_versions v where v.id = f.artwork_version_id;
alter table public.artwork_feedback
  alter column proof_package_id set not null,
  add constraint artwork_feedback_package_fk foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id),
  add constraint artwork_feedback_id_org_key unique (id, organisation_id);

create table public.artwork_feedback_files (
  feedback_id      uuid not null,
  organisation_id  uuid not null,
  file_id          uuid not null,
  kind             public.feedback_file_kind not null,
  primary key (feedback_id, file_id),
  foreign key (feedback_id, organisation_id) references public.artwork_feedback (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
insert into public.artwork_feedback_files (feedback_id, organisation_id, file_id, kind)
select f.id, f.organisation_id, f.attachment_file_id,
       case when lower(pf.original_filename) like '%.pdf' then 'annotated_pdf'::public.feedback_file_kind else 'supporting'::public.feedback_file_kind end
  from public.artwork_feedback f join public.project_files pf on pf.id = f.attachment_file_id;
create trigger append_only before update or delete on public.artwork_feedback_files
  for each row execute function private.reject_mutation();

-- Submitted feedback is never edited; clarifications are appended here.
create table public.artwork_feedback_amendments (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  feedback_id      uuid not null,
  body             text not null check (char_length(body) between 1 and 20000),
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  foreign key (feedback_id, organisation_id) references public.artwork_feedback (id, organisation_id)
);
create trigger append_only before update or delete on public.artwork_feedback_amendments
  for each row execute function private.reject_mutation();

-- Derive the package from the version, so callers cannot mismatch them.
create or replace function private.derive_proof_package()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select proof_package_id into new.proof_package_id from public.artwork_versions where id = new.artwork_version_id;
  return new;
end;
$$;
create trigger derive_package before insert on public.artwork_feedback
  for each row execute function private.derive_proof_package();

-- Feedback rows: only status fields may ever change; never deleted.
create or replace function private.guard_feedback()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then raise exception 'feedback_is_permanent' using errcode = '42501'; end if;
  if (to_jsonb(new) - array['status', 'status_changed_at', 'status_changed_by'])
     is distinct from (to_jsonb(old) - array['status', 'status_changed_at', 'status_changed_by']) then
    raise exception 'feedback_is_permanent' using errcode = '42501', hint = 'Add an amendment instead.';
  end if;
  return new;
end;
$$;
create trigger guard_write before update or delete on public.artwork_feedback
  for each row execute function private.guard_feedback();

-- Feedback is created only through submit_artwork_feedback() (Milestone 3).
drop policy artwork_feedback_insert on public.artwork_feedback;
revoke insert on public.artwork_feedback from authenticated;

-- ---------------------------------------------------------------------------
-- Approval permissions: optional proof-package scope
-- ---------------------------------------------------------------------------
alter table public.artwork_approval_permissions
  add column proof_package_id uuid,
  add constraint approval_permissions_package_needs_project check (proof_package_id is null or project_id is not null),
  add constraint approval_permissions_package_fk foreign key (proof_package_id, project_id) references public.proof_packages (id, project_id);
drop index public.approval_permissions_one_active;
create unique index approval_permissions_one_active on public.artwork_approval_permissions (
  organisation_id, user_id,
  coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(proof_package_id, '00000000-0000-0000-0000-000000000000'::uuid)) where revoked_at is null;
grant insert (proof_package_id) on public.artwork_approval_permissions to authenticated;

-- Package-aware authority check: package grant > project grant > organisation grant.
create or replace function private.active_approval_permission_for_version(p_version uuid, p_user uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select ap.id
  from public.artwork_versions v
  join public.artwork_approval_permissions ap
    on ap.organisation_id = v.organisation_id and ap.user_id = p_user and ap.revoked_at is null
   and (ap.project_id is null or ap.project_id = v.project_id)
   and (ap.proof_package_id is null or ap.proof_package_id = v.proof_package_id)
  join public.organisation_memberships m on m.organisation_id = v.organisation_id and m.user_id = p_user and m.status = 'active'
  join public.profiles pr on pr.id = p_user and pr.status = 'active'
  join public.organisations o on o.id = v.organisation_id and o.status = 'active'
  where v.id = p_version
  order by (ap.proof_package_id is null), (ap.project_id is null), ap.granted_at
  limit 1;
$$;
revoke execute on function private.active_approval_permission_for_version(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Approvals: package, type, approver role, confirmation, approved files
-- ---------------------------------------------------------------------------
alter table public.artwork_approvals disable trigger artwork_approvals_immutable;   -- one-off back-fill (this transaction only)

alter table public.artwork_approvals
  add column proof_package_id uuid,
  add column approval_type public.approval_type,
  add column approver_role text,
  add column confirmation jsonb not null default '{}'::jsonb;
update public.artwork_approvals a
   set proof_package_id = v.proof_package_id,
       approval_type = case when a.channel = 'portal' then 'client'::public.approval_type else 'client_recorded'::public.approval_type end,
       approver_role = case when a.channel = 'portal' then 'designated_client_approver' else 'red_cherry_administrator' end,
       confirmation = jsonb_build_object('confirmed', true, 'backfilled', true)
  from public.artwork_versions v where v.id = a.artwork_version_id;
alter table public.artwork_approvals
  alter column proof_package_id set not null,
  alter column approval_type set not null,
  alter column approver_role set not null,
  add constraint artwork_approvals_package_fk foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id),
  add constraint artwork_approvals_role_check check (approver_role in ('designated_client_approver', 'red_cherry_administrator')),
  add constraint artwork_approvals_id_org_key unique (id, organisation_id);
alter table public.artwork_approvals drop constraint artwork_approvals_channel_shape;
alter table public.artwork_approvals add constraint artwork_approvals_type_shape check (
  (approval_type = 'client' and channel = 'portal' and approver_role = 'designated_client_approver'
     and approver_id is not null and permission_id is not null and recorded_by is null)
  or (approval_type = 'internal' and channel = 'portal' and approver_role = 'red_cherry_administrator'
     and approver_id is not null and permission_id is null and recorded_by is null)
  or (approval_type = 'client_recorded' and channel <> 'portal' and approver_role = 'red_cherry_administrator'
     and approver_id is null and permission_id is null and recorded_by is not null
     and client_contact_name is not null and received_at is not null)
);
alter table public.artwork_approvals drop constraint artwork_approvals_artwork_version_id_approver_id_key;
drop index public.artwork_approvals_one_recorded_per_version;
-- ONE authoritative client sign-off per version (portal or recorded), and one internal approval.
create unique index artwork_approvals_one_client_per_version on public.artwork_approvals (artwork_version_id)
  where approval_type in ('client', 'client_recorded');
create unique index artwork_approvals_one_internal_per_version on public.artwork_approvals (artwork_version_id)
  where approval_type = 'internal';
create trigger derive_package before insert on public.artwork_approvals
  for each row execute function private.derive_proof_package();

-- Exactly which files (and checksums) were approved.
create table public.artwork_approval_files (
  approval_id        uuid not null,
  organisation_id    uuid not null,
  file_id            uuid not null,
  original_filename  text not null,
  size_bytes         bigint,
  sha256             text,
  primary key (approval_id, file_id),
  foreign key (approval_id, organisation_id) references public.artwork_approvals (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
insert into public.artwork_approval_files (approval_id, organisation_id, file_id, original_filename, size_bytes, sha256)
select a.id, a.organisation_id, vf.file_id, vf.original_filename, vf.size_bytes, vf.sha256
  from public.artwork_approvals a join public.artwork_version_files vf on vf.artwork_version_id = a.artwork_version_id;
create trigger append_only before update or delete on public.artwork_approval_files for each row execute function private.reject_mutation();
create trigger no_truncate before truncate on public.artwork_approval_files for each statement execute function private.reject_mutation();

alter table public.artwork_approvals enable trigger artwork_approvals_immutable;

-- Updated declarations (brief §10). Earlier wording stays for historical records.
update public.approval_declarations set is_current = false where is_current;
insert into public.approval_declarations (version, body, is_current) values
  ('client-v2', 'I confirm that I have reviewed the artwork files listed above and approve this specific version for the agreed next stage of production or delivery.', true),
  ('internal-v1', 'I confirm that I have reviewed the artwork files listed above and approve this specific version on behalf of Red Cherry Marketing & Design.', false);

-- ---------------------------------------------------------------------------
-- Row level security for the new tables
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['proof_packages', 'proof_package_reviewers', 'artwork_version_files', 'artwork_feedback_files',
                           'artwork_feedback_amendments', 'artwork_approval_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Packages: clients see a package only once something has been published in it.
grant select on public.proof_packages to authenticated;
grant insert (organisation_id, project_id, title, description), update (title, description) on public.proof_packages to authenticated;
create policy proof_packages_select on public.proof_packages for select to authenticated using (
  (select private.is_admin()) or (status <> 'draft' and private.can_access_project(project_id))
);
create policy proof_packages_admin_insert on public.proof_packages for insert to authenticated
  with check ((select private.is_admin()) and status = 'draft' and current_version_id is null);
create policy proof_packages_admin_update on public.proof_packages for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

grant select, delete on public.proof_package_reviewers to authenticated;
grant insert (proof_package_id, organisation_id, user_id) on public.proof_package_reviewers to authenticated;
create policy package_reviewers_select on public.proof_package_reviewers for select to authenticated using (
  (select private.is_admin()) or user_id = (select auth.uid())
);
create policy package_reviewers_admin_insert on public.proof_package_reviewers for insert to authenticated with check ((select private.is_admin()));
create policy package_reviewers_admin_delete on public.proof_package_reviewers for delete to authenticated using ((select private.is_admin()));

-- Version files follow their version's visibility (published / superseded only).
grant select on public.artwork_version_files to authenticated;
create policy version_files_select on public.artwork_version_files for select to authenticated using (
  (select private.is_admin()) or exists (
    select 1 from public.artwork_versions v
     where v.id = artwork_version_id and v.status in ('published', 'superseded') and private.can_access_project(v.project_id))
);

grant select on public.artwork_feedback_files, public.artwork_feedback_amendments to authenticated;
create policy feedback_files_select on public.artwork_feedback_files for select to authenticated using (
  exists (select 1 from public.artwork_feedback f where f.id = feedback_id and private.can_access_project(f.project_id))
);
create policy feedback_amendments_select on public.artwork_feedback_amendments for select to authenticated using (
  exists (select 1 from public.artwork_feedback f where f.id = feedback_id and private.can_access_project(f.project_id))
);

grant select on public.artwork_approval_files to authenticated;
create policy approval_files_select on public.artwork_approval_files for select to authenticated using (
  exists (select 1 from public.artwork_approvals a where a.id = approval_id and private.can_access_project(a.project_id))
);

-- Versions are created and published only through the publishing functions (Milestone 2).
drop policy artwork_versions_admin_insert on public.artwork_versions;
drop policy artwork_versions_admin_update on public.artwork_versions;
revoke insert, update on public.artwork_versions from authenticated;

-- Internal approval authority is never writable through the API.
-- (profiles column grants already exclude it; the guard below also rejects it.)

-- ---------------------------------------------------------------------------
-- Existing functions adapted to Stage 3
-- ---------------------------------------------------------------------------

create or replace function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new; -- service role / migrations / SECURITY DEFINER functions
  end if;
  if new.id <> old.id or new.email is distinct from old.email or new.is_admin is distinct from old.is_admin
     or new.can_approve_internally is distinct from old.can_approve_internally then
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
create or replace function private.guard_project_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    -- Stage 3: proof-review statuses are selectable again (project status is separate from package status).
    if new.status = 'awaiting_review' then
      raise exception 'status_retired' using errcode = '42501';
    end if;
  end if;
  if new.status = 'archived' and (tg_op = 'INSERT' or old.status is distinct from 'archived') then
    new.archived_at := now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;
  return new;
end;
$$;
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
  if (new.organisation_id, new.user_id, new.project_id, new.proof_package_id, new.granted_by, new.granted_at)
       is distinct from (old.organisation_id, old.user_id, old.project_id, old.proof_package_id, old.granted_by, old.granted_at) then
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
create or replace function public.remove_file(p_file_id uuid)
returns table (bucket text, object_path text)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_file public.project_files;
  v_req_status public.job_request_status;
begin
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found or v_file.status = 'deleted' then raise exception 'file_not_found' using errcode = 'P0002'; end if;
  select status into v_req_status from public.job_requests where id = v_file.job_request_id;
  if not (private.is_admin()
          or (v_file.uploaded_by = auth.uid() and private.session_ok()
              and (v_file.status in ('pending_upload', 'quarantined', 'rejected') or v_req_status = 'draft'))) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  -- Files that belong to a published artwork version or an approval are permanent.
  if exists (select 1 from public.artwork_version_files vf join public.artwork_versions v on v.id = vf.artwork_version_id
              where vf.file_id = v_file.id and v.status <> 'draft')
     or exists (select 1 from public.artwork_approval_files af where af.file_id = v_file.id) then
    raise exception 'file_is_part_of_published_artwork' using errcode = '42501';
  end if;
  delete from public.artwork_version_files where file_id = v_file.id;  -- drafts only (guarded)
  update public.project_files set status = 'deleted', deleted_at = now() where id = v_file.id;
  delete from public.moodboard_items i using public.project_moodboards b
   where i.project_file_id = v_file.id and b.id = i.moodboard_id and b.status = 'draft';
  update public.moodboard_items set removed_at = now() where project_file_id = v_file.id and removed_at is null;
  perform private.log_activity('file.removed', 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
    jsonb_build_object('filename', v_file.original_filename));
  return query select v_file.bucket, v_file.object_path;
end;
$$;
create or replace function public.set_file_visibility(p_file_id uuid, p_client_visible boolean)
returns public.project_files
language plpgsql security definer
set search_path = ''
as $$
declare
  v_file public.project_files;
  v_title text;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found then raise exception 'file_not_found' using errcode = 'P0002'; end if;
  if p_client_visible and v_file.category = 'working_file' then
    raise exception 'working_files_are_internal' using errcode = 'P0001';
  end if;
  if v_file.category = 'proof' then
    raise exception 'proof_visibility_follows_publication' using errcode = 'P0001';
  end if;
  if v_file.client_visible = p_client_visible then return v_file; end if;
  update public.project_files
     set client_visible = p_client_visible, visibility_changed_by = auth.uid(), visibility_changed_at = now()
   where id = v_file.id returning * into v_file;
  perform private.log_activity(case when p_client_visible then 'file.shared' else 'file.hidden' end, 'project_files',
    v_file.id::text, v_file.organisation_id, v_file.project_id, jsonb_build_object('filename', v_file.original_filename),
    p_client_visible);
  if p_client_visible and v_file.status = 'available' and v_file.project_id is not null
     and v_file.category in ('client_document', 'deliverable') then
    select title into v_title from public.projects where id = v_file.project_id;
    perform private.notify_project_clients(v_file.project_id, 'file.shared', 'client_documents_available',
      jsonb_build_object('file_id', v_file.id, 'filename', v_file.original_filename, 'project_id', v_file.project_id,
                         'project_title', v_title), 'docs:' || v_file.id::text);
  end if;
  return v_file;
end;
$$;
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

  v_permission := private.active_approval_permission_for_version(v_version.id, v_uid);
  if v_permission is null then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;

  if not exists (select 1 from public.artwork_version_files where artwork_version_id = v_version.id) then
    raise exception 'approval_version_has_no_files' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
              where vf.artwork_version_id = v_version.id and (f.status <> 'available' or f.scan_status <> 'clean')) then
    raise exception 'approval_file_not_released' using errcode = 'P0001';
  end if;
  select f.* into v_file from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
   where vf.artwork_version_id = v_version.id order by vf.sort_order, f.original_filename limit 1;

  select * into v_decl from public.approval_declarations where version = p_declaration_version and is_current;
  if not found then
    raise exception 'approval_declaration_outdated' using errcode = 'P0001';
  end if;

  -- Already approved by this user (different key): return the existing record.
  -- One authoritative client sign-off per version: a second (or simultaneous)
  -- approval returns the existing record instead of creating another.
  select * into v_existing from public.artwork_approvals
   where artwork_version_id = v_version.id and approval_type in ('client', 'client_recorded');
  if found then
    return v_existing;
  end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, permission_id,
    declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation
  ) values (
    v_version.organisation_id, v_version.project_id, v_version.id, v_uid, v_permission,
    v_decl.version, v_decl.body, v_project.title, v_version.version_number,
    (select string_agg(f2.original_filename, ', ' order by vf2.sort_order, f2.original_filename) from public.artwork_version_files vf2 join public.project_files f2 on f2.id = vf2.file_id where vf2.artwork_version_id = v_version.id),
    v_file.sha256, p_idempotency_key, 'client', 'designated_client_approver',
    jsonb_build_object('confirmed', true, 'at', now())
  ) returning * into v_result;

  insert into public.artwork_approval_files (approval_id, organisation_id, file_id, original_filename, size_bytes, sha256)
  select v_result.id, v_result.organisation_id, vf.file_id, f.original_filename, f.size_bytes, f.sha256
    from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
   where vf.artwork_version_id = v_version.id;
  update public.artwork_versions set review_status = 'approved' where id = v_version.id;
  update public.proof_packages set status = 'approved' where id = v_version.proof_package_id;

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

  if exists (select 1 from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
              where vf.artwork_version_id = v_version.id and (f.status <> 'available' or f.scan_status <> 'clean'))
     or not exists (select 1 from public.artwork_version_files where artwork_version_id = v_version.id) then
    raise exception 'approval_file_not_released' using errcode = 'P0001';
  end if;
  select f.* into v_file from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
   where vf.artwork_version_id = v_version.id order by vf.sort_order, f.original_filename limit 1;

  if p_client_contact_user_id is not null and not exists (
    select 1 from public.organisation_memberships m
     where m.organisation_id = v_version.organisation_id and m.user_id = p_client_contact_user_id
  ) then
    raise exception 'approval_contact_not_in_organisation' using errcode = 'P0001';
  end if;

  select * into v_existing from public.artwork_approvals
   where artwork_version_id = v_version.id and approval_type in ('client', 'client_recorded');
  if found then
    return v_existing;
  end if;

  select * into v_decl from public.approval_declarations where version = 'recorded-v1';

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, channel, recorded_by,
    client_contact_name, client_contact_user_id, received_at, evidence_notes,
    declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation
  ) values (
    v_version.organisation_id, v_version.project_id, v_version.id, p_channel, v_uid,
    v_name, p_client_contact_user_id, p_received_at, nullif(trim(p_evidence_notes), ''),
    v_decl.version, v_decl.body, v_project.title, v_version.version_number,
    (select string_agg(f2.original_filename, ', ' order by vf2.sort_order, f2.original_filename) from public.artwork_version_files vf2 join public.project_files f2 on f2.id = vf2.file_id where vf2.artwork_version_id = v_version.id),
    v_file.sha256, p_idempotency_key, 'client_recorded', 'red_cherry_administrator',
    jsonb_build_object('confirmed', true, 'at', now(), 'recorded_by', v_uid)
  ) returning * into v_result;

  insert into public.artwork_approval_files (approval_id, organisation_id, file_id, original_filename, size_bytes, sha256)
  select v_result.id, v_result.organisation_id, vf.file_id, f.original_filename, f.size_bytes, f.sha256
    from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id
   where vf.artwork_version_id = v_version.id;
  update public.artwork_versions set review_status = 'approved' where id = v_version.id;
  update public.proof_packages set status = 'approved' where id = v_version.proof_package_id;

  update public.projects set status = 'approved' where id = v_project.id;

  perform private.log_activity(
    'artwork.approval_recorded', 'artwork_approvals', v_result.id::text, v_result.organisation_id, v_result.project_id,
    jsonb_build_object('artwork_version_id', v_version.id, 'version_number', v_version.version_number,
                       'channel', p_channel, 'client_contact_name', v_name, 'received_at', p_received_at),
    true);

  return v_result;
end;
$$;
