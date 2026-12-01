-- =============================================================================
-- Migration 010 — Stage 2 data model + access control
--   project categories, project & request fields, request thread, mood boards,
--   file lifecycle / visibility rules, RLS and grants.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Project categories (editable by administrators)
-- ---------------------------------------------------------------------------
create table public.project_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 2 and 80),
  sort_order  integer not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
insert into public.project_categories (name, sort_order) values
  ('Branding & Identity', 10), ('Graphic Design', 20), ('Packaging & Labels', 30), ('Print Design', 40),
  ('Social Media & Digital', 50), ('Advertising & Marketing', 60), ('Website & Digital Assets', 70), ('Other', 80);

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------
update public.projects set status = 'new_request' where status = 'awaiting_review';
alter table public.projects rename column deadline to agreed_completion_date;
alter table public.projects
  add column category_id uuid references public.project_categories (id),
  add column priority public.project_priority not null default 'normal',
  add column requested_completion_date date,
  add column archived_at timestamptz,
  add column source_job_request_id uuid unique,
  add column last_activity_at timestamptz not null default now();
alter table public.projects
  add constraint projects_source_request_fk
  foreign key (source_job_request_id, organisation_id) references public.job_requests (id, organisation_id);
create index on public.projects (last_activity_at desc);
create index on public.projects (category_id);

-- ---------------------------------------------------------------------------
-- Job requests
-- ---------------------------------------------------------------------------
alter table public.job_requests
  add column category_id uuid references public.project_categories (id),
  add column intended_use text check (char_length(intended_use) <= 2000),
  add column additional_notes text check (char_length(additional_notes) <= 5000),
  add column briefing_method public.briefing_method not null default 'written',
  add column preferred_colours text check (char_length(preferred_colours) <= 500),
  add column avoid_colours text check (char_length(avoid_colours) <= 500),
  add column style_keywords text check (char_length(style_keywords) <= 500),
  add column typography_aesthetic text check (char_length(typography_aesthetic) <= 1000),
  add column desired_feeling text check (char_length(desired_feeling) <= 1000),
  add column dislikes text check (char_length(dislikes) <= 2000),
  add column submitted_snapshot jsonb,
  add column reviewed_by uuid references public.profiles (id),
  add column decided_at timestamptz,
  add column decision_note text check (char_length(decision_note) <= 2000);
create index on public.job_requests (organisation_id, submitted_at desc);

-- Append-only request thread: information requests, client replies/addenda,
-- decisions, mood board revisions. Written only by workflow functions.
create table public.job_request_updates (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  job_request_id   uuid not null,
  kind             public.request_update_kind not null,
  body             text check (char_length(body) <= 10000),
  metadata         jsonb not null default '{}'::jsonb,
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  foreign key (job_request_id, organisation_id) references public.job_requests (id, organisation_id)
);
create index on public.job_request_updates (job_request_id, created_at);
create trigger append_only before update or delete on public.job_request_updates
  for each row execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- Project files: lifecycle + category / visibility rules
-- ---------------------------------------------------------------------------
alter table public.project_files
  add column upload_completed_at timestamptz,
  add column scan_attempts integer not null default 0,
  add column scan_locked_at timestamptz,
  add column scan_error text check (char_length(scan_error) <= 1000),
  add column visibility_changed_by uuid references public.profiles (id),
  add column visibility_changed_at timestamptz,
  -- Red Cherry working files can never be shared with clients.
  add constraint project_files_working_internal check (category <> 'working_file' or client_visible = false),
  -- Mood board images are raster only (safe previews; no SVG / active content).
  add constraint project_files_moodboard_raster check (
    category <> 'moodboard_image' or lower(original_filename) ~ '\.(jpe?g|png|webp)$');
create index project_files_scan_queue on public.project_files (upload_completed_at) where status = 'quarantined';
create index project_files_abandoned on public.project_files (created_at) where status = 'pending_upload';

-- Least privilege: file metadata is created only through create_upload_slot()
-- (validated: access, category for role, type, live bucket size limit, safe
-- object name). Visibility changes only through set_file_visibility().
drop policy project_files_client_insert on public.project_files;
drop policy project_files_admin_insert on public.project_files;
revoke insert on public.project_files from authenticated;
revoke update on public.project_files from authenticated;

-- Released bucket: only the scan worker (service role) writes. Admin proofs
-- are uploaded to quarantine and scanned like everything else.
drop policy "project-files: admin upload" on storage.objects;

-- ---------------------------------------------------------------------------
-- Mood boards (addendum §6)
-- ---------------------------------------------------------------------------
create table public.project_moodboards (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id) on delete restrict,
  project_id       uuid,
  job_request_id   uuid,
  title            text not null default 'Mood board' check (char_length(title) between 1 and 200),
  description      text check (char_length(description) <= 5000),
  status           public.moodboard_status not null default 'draft',
  created_by       uuid not null default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  submitted_at     timestamptz,
  last_revised_at  timestamptz,
  unique (id, organisation_id),
  check (project_id is not null or job_request_id is not null),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id),
  foreign key (job_request_id, organisation_id) references public.job_requests (id, organisation_id)
);
create unique index project_moodboards_one_per_request on public.project_moodboards (job_request_id) where job_request_id is not null;
create index on public.project_moodboards (project_id);

create table public.moodboard_items (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  moodboard_id     uuid not null,
  item_type        public.moodboard_item_type not null,
  project_file_id  uuid,
  external_url     text,
  caption          text check (char_length(caption) <= 300),
  likes_notes      text check (char_length(likes_notes) <= 2000),
  dislikes_notes   text check (char_length(dislikes_notes) <= 2000),
  sort_order       integer not null default 0,
  created_by       uuid not null default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  removed_at       timestamptz,
  foreign key (moodboard_id, organisation_id) references public.project_moodboards (id, organisation_id) on delete cascade,
  foreign key (project_file_id, organisation_id) references public.project_files (id, organisation_id),
  check (
    (item_type = 'uploaded_image' and project_file_id is not null and external_url is null)
    or (item_type = 'external_link' and external_url is not null and project_file_id is null)
  ),
  -- Plain http(s) links only; never javascript:, data:, etc.
  check (external_url is null or (char_length(external_url) <= 2000 and external_url ~* '^https?://[^\s<>"''`]+$'))
);
create index on public.moodboard_items (moodboard_id, sort_order);

create table public.moodboard_revisions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  moodboard_id     uuid not null,
  summary          text check (char_length(summary) <= 1000),
  snapshot         jsonb not null,
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  foreign key (moodboard_id, organisation_id) references public.project_moodboards (id, organisation_id)
);
create trigger append_only before update or delete on public.moodboard_revisions
  for each row execute function private.reject_mutation();

create trigger touch before update on public.project_moodboards for each row execute function private.touch_updated_at();
create trigger touch before update on public.moodboard_items for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Mood board access helpers
-- ---------------------------------------------------------------------------
create or replace function private.can_view_moodboard(p_board uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.project_moodboards b
     where b.id = p_board
       and ((b.project_id is not null and private.can_access_project(b.project_id))
         or (b.job_request_id is not null and private.can_access_job_request(b.job_request_id)))
  );
$$;

-- Clients may edit: the requester (or an org manager) while the request is
-- open, or project members once the board belongs to an active project.
create or replace function private.can_edit_moodboard(p_board uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or (private.session_ok() and exists (
    select 1
      from public.project_moodboards b
      left join public.job_requests j on j.id = b.job_request_id
      left join public.projects p on p.id = b.project_id
     where b.id = p_board and b.status <> 'archived'
       and (
         (p.id is not null and private.can_access_project(p.id)
            and p.status not in ('archived', 'completed', 'declined'))
         or (p.id is null and j.id is not null
            and (j.submitted_by = auth.uid() or private.is_org_manager(j.organisation_id))
            and private.is_org_member(j.organisation_id)
            and j.status in ('draft', 'submitted', 'under_review', 'awaiting_information'))
       )
  ));
$$;
revoke execute on function private.can_view_moodboard(uuid), private.can_edit_moodboard(uuid) from public, anon;
grant execute on function private.can_view_moodboard(uuid), private.can_edit_moodboard(uuid) to authenticated;

-- Item guard: identity columns are immutable; after a board is submitted items
-- are soft-removed (removed_at), never hard-deleted by clients.
create or replace function private.guard_moodboard_item()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_status public.moodboard_status;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    select status into v_status from public.project_moodboards where id = old.moodboard_id;
    if v_status <> 'draft' then
      raise exception 'moodboard_submitted_use_remove' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.moodboard_id, new.organisation_id, new.item_type, new.project_file_id, new.created_by, new.created_at)
       is distinct from (old.moodboard_id, old.organisation_id, old.item_type, old.project_file_id, old.created_by, old.created_at) then
    raise exception 'moodboard_item_identity_immutable' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and new.project_file_id is not null and not exists (
    select 1 from public.project_files f
     where f.id = new.project_file_id and f.category = 'moodboard_image'
       and f.status not in ('deleted', 'rejected')
       and (f.uploaded_by = auth.uid() or private.is_admin())
  ) then
    raise exception 'moodboard_image_invalid' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_write before insert or update or delete on public.moodboard_items
  for each row execute function private.guard_moodboard_item();

-- ---------------------------------------------------------------------------
-- RLS + grants for new tables
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['project_categories', 'job_request_updates', 'project_moodboards', 'moodboard_items', 'moodboard_revisions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- categories
grant select on public.project_categories to authenticated;
grant insert (name, sort_order, is_active), update (name, sort_order, is_active) on public.project_categories to authenticated;
create policy categories_select on public.project_categories for select to authenticated using ((select private.session_ok()));
create policy categories_admin_insert on public.project_categories for insert to authenticated with check ((select private.is_admin()));
create policy categories_admin_update on public.project_categories for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- request thread (read-only through the API)
grant select on public.job_request_updates to authenticated;
create policy request_updates_select on public.job_request_updates for select to authenticated
  using (private.can_access_job_request(job_request_id));

-- mood boards
grant select on public.project_moodboards to authenticated;
grant insert (organisation_id, job_request_id, title, description) on public.project_moodboards to authenticated;
grant update (title, description) on public.project_moodboards to authenticated;
create policy moodboards_select on public.project_moodboards for select to authenticated using (
  (select private.is_admin())
  or (project_id is not null and private.can_access_project(project_id))
  or (job_request_id is not null and private.can_access_job_request(job_request_id))
);
create policy moodboards_insert on public.project_moodboards for insert to authenticated with check (
  created_by = (select auth.uid()) and project_id is null and job_request_id is not null
  and exists (select 1 from public.job_requests j
               where j.id = job_request_id and j.organisation_id = project_moodboards.organisation_id
                 and j.status = 'draft'
                 and (j.submitted_by = (select auth.uid()) or (select private.is_admin())))
);
create policy moodboards_update on public.project_moodboards for update to authenticated
  using (private.can_edit_moodboard(id)) with check (private.can_edit_moodboard(id));

-- mood board items
grant select, delete on public.moodboard_items to authenticated;
grant insert (organisation_id, moodboard_id, item_type, project_file_id, external_url, caption, likes_notes, dislikes_notes, sort_order)
  on public.moodboard_items to authenticated;
grant update (caption, likes_notes, dislikes_notes, sort_order, external_url, removed_at) on public.moodboard_items to authenticated;
create policy moodboard_items_select on public.moodboard_items for select to authenticated
  using (private.can_view_moodboard(moodboard_id));
create policy moodboard_items_insert on public.moodboard_items for insert to authenticated with check (
  created_by = (select auth.uid()) and removed_at is null and private.can_edit_moodboard(moodboard_id)
  and exists (select 1 from public.project_moodboards b where b.id = moodboard_id and b.organisation_id = moodboard_items.organisation_id)
);
create policy moodboard_items_update on public.moodboard_items for update to authenticated
  using (private.can_edit_moodboard(moodboard_id)) with check (private.can_edit_moodboard(moodboard_id));
create policy moodboard_items_delete on public.moodboard_items for delete to authenticated
  using (private.can_edit_moodboard(moodboard_id));

-- revisions (read-only through the API)
grant select on public.moodboard_revisions to authenticated;
create policy moodboard_revisions_select on public.moodboard_revisions for select to authenticated
  using (private.can_view_moodboard(moodboard_id));

-- New project / request columns writable through the API
grant insert (category_id, priority, requested_completion_date, agreed_completion_date)
  on public.projects to authenticated;
grant update (category_id, priority, requested_completion_date, agreed_completion_date)
  on public.projects to authenticated;
grant insert (category_id, intended_use, additional_notes, briefing_method, preferred_colours, avoid_colours,
              style_keywords, typography_aesthetic, desired_feeling, dislikes, preferred_deadline)
  on public.job_requests to authenticated;
grant update (category_id, intended_use, additional_notes, briefing_method, preferred_colours, avoid_colours,
              style_keywords, typography_aesthetic, desired_feeling, dislikes)
  on public.job_requests to authenticated;
-- Request status / decisions change only through workflow functions.
revoke update (status, project_id) on public.job_requests from authenticated;
