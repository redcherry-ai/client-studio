-- Enhancement E3b (spec v1.5 §10) — design concept selection.
--
-- * A proof package of type `concept_selection` presents several concepts
--   (A, B, C…) with files, a description, an optional rationale and a brief /
--   mood board reference. Red Cherry sets what the client may do: pick one or
--   several, rank, ask for changes, say none are suitable, and who may make
--   the FINAL selection (designated approvers only, or anyone on the project).
-- * Publishing freezes the concepts and their files.
-- * Client responses (individual preferences and final selections) are
--   append-only. A new response supersedes the same person's previous one of
--   the same kind; nothing is overwritten. Red Cherry is notified immediately.
-- * A concept selection is NEVER an approval: a concept package cannot have
--   artwork versions or approvals and cannot reach the `approved` status
--   (database constraints and triggers, not just the user interface).
-- * Red Cherry develops a chosen concept into a normal artwork proof: a new
--   package with a draft version holding that concept's files.

alter table public.proof_packages
  add column concept_allow_multiple   boolean not null default false,
  add column concept_allow_ranking    boolean not null default false,
  add column concept_allow_changes    boolean not null default true,
  add column concept_allow_none       boolean not null default true,
  add column concept_final_restricted boolean not null default true,
  add column concept_published_at     timestamptz,
  add column concept_closed_at        timestamptz,   -- set when Red Cherry develops a concept: no further selections
  add column concept_publish_key      uuid unique,
  add column selected_response_id     uuid,
  add column developed_from_concept_id uuid,
  add constraint concept_never_approved check (proof_type <> 'concept_selection' or status <> 'approved'),
  add constraint direction_only_for_concepts check (status <> 'direction_selected' or proof_type = 'concept_selection');
grant update (concept_allow_multiple, concept_allow_ranking, concept_allow_changes, concept_allow_none, concept_final_restricted)
  on public.proof_packages to authenticated;  -- admins only (RLS); locked after publishing by the guard below

create table public.design_concepts (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  project_id       uuid not null,
  proof_package_id uuid not null,
  label            text not null check (char_length(label) between 1 and 3),
  title            text not null check (char_length(title) between 1 and 120),
  description      text check (char_length(description) <= 4000),
  rationale        text check (char_length(rationale) <= 4000),
  reference_note   text check (char_length(reference_note) <= 1000),
  sort_order       integer not null default 0,
  created_by       uuid default auth.uid() references public.profiles (id),
  created_at       timestamptz not null default now(),
  unique (id, organisation_id),
  unique (proof_package_id, label),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id)
);
create trigger audit after insert or update or delete on public.design_concepts for each row execute function private.audit_row();
alter table public.proof_packages add constraint proof_packages_developed_from_fk foreign key (developed_from_concept_id) references public.design_concepts (id);

create table public.design_concept_files (
  concept_id        uuid not null,
  organisation_id   uuid not null,
  file_id           uuid not null,
  sort_order        integer not null default 0,
  original_filename text,
  size_bytes        bigint,
  sha256            text,
  primary key (concept_id, file_id),
  foreign key (concept_id, organisation_id) references public.design_concepts (id, organisation_id) on delete cascade,
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);

create table public.concept_responses (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  project_id       uuid not null,
  proof_package_id uuid not null,
  submitted_by     uuid not null references public.profiles (id),
  kind             text not null check (kind in ('preference', 'final')),
  none_suitable    boolean not null default false,
  reason           text check (char_length(reason) <= 4000),
  combination_note text check (char_length(combination_note) <= 4000),
  supersedes_id    uuid references public.concept_responses (id),
  idempotency_key  uuid not null unique,
  created_at       timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id)
);
create index concept_responses_package on public.concept_responses (proof_package_id, created_at desc);
create trigger append_only before update or delete on public.concept_responses for each row execute function private.reject_mutation();
create trigger no_truncate before truncate on public.concept_responses for each statement execute function private.reject_mutation();
alter table public.proof_packages add constraint proof_packages_selected_response_fk foreign key (selected_response_id) references public.concept_responses (id);

create table public.concept_response_items (
  response_id     uuid not null,
  organisation_id uuid not null,
  concept_id      uuid not null,
  preferred       boolean not null default false,
  rank            integer check (rank between 1 and 26),
  likes           text check (char_length(likes) <= 2000),
  dislikes        text check (char_length(dislikes) <= 2000),
  changes         text check (char_length(changes) <= 2000),
  primary key (response_id, concept_id),
  foreign key (response_id, organisation_id) references public.concept_responses (id, organisation_id),
  foreign key (concept_id, organisation_id) references public.design_concepts (id, organisation_id)
);
create trigger append_only before update or delete on public.concept_response_items for each row execute function private.reject_mutation();
create trigger no_truncate before truncate on public.concept_response_items for each statement execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- Guards: concepts only in concept packages, frozen once published; concept
-- packages never get versions or approvals.
-- ---------------------------------------------------------------------------
create or replace function private.guard_design_concept()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_pkg public.proof_packages;
  v_row record := coalesce(new, old);
begin
  select * into v_pkg from public.proof_packages where id = v_row.proof_package_id;
  if v_pkg.proof_type <> 'concept_selection' then raise exception 'not_a_concept_package' using errcode = 'P0001'; end if;
  if v_pkg.concept_published_at is not null then raise exception 'concepts_published' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' then
    new.organisation_id := v_pkg.organisation_id;
    new.project_id := v_pkg.project_id;
    if new.label is null or new.label = '' then
      select coalesce(chr(65 + count(*)::integer), 'A') into new.label from public.design_concepts where proof_package_id = v_pkg.id;
    end if;
  elsif tg_op = 'UPDATE' and (new.proof_package_id, new.organisation_id, new.project_id) is distinct from (old.proof_package_id, old.organisation_id, old.project_id) then
    raise exception 'immutable_column' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end; $$;
create trigger guard before insert or update or delete on public.design_concepts for each row execute function private.guard_design_concept();

create or replace function private.guard_design_concept_file()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_c public.design_concepts;
  v_pkg public.proof_packages;
  v_f public.project_files;
  v_row record := coalesce(new, old);
begin
  select * into v_c from public.design_concepts where id = v_row.concept_id;
  if not found then return case when tg_op = 'DELETE' then old else new end; end if;  -- cascading delete of the concept
  select * into v_pkg from public.proof_packages where id = v_c.proof_package_id;
  -- Publishing snapshots filenames / checksums inside publish_concept_review (flagged by a transaction setting).
  if v_pkg.concept_published_at is not null and coalesce(current_setting('app.concept_publishing', true), '') <> v_pkg.id::text then
    raise exception 'concepts_published' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    select * into v_f from public.project_files where id = new.file_id;
    if v_f.project_id is distinct from v_c.project_id or v_f.category <> 'proof' or v_f.status = 'deleted' then
      raise exception 'file_not_in_project' using errcode = 'P0001';
    end if;
    new.organisation_id := v_c.organisation_id;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end; $$;
create trigger guard before insert or update or delete on public.design_concept_files for each row execute function private.guard_design_concept_file();

-- Package settings are fixed once the concepts are published.
create or replace function private.guard_concept_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.concept_published_at is not null and
     (new.concept_allow_multiple, new.concept_allow_ranking, new.concept_allow_changes, new.concept_allow_none, new.concept_final_restricted, new.concept_published_at, new.proof_type)
     is distinct from
     (old.concept_allow_multiple, old.concept_allow_ranking, old.concept_allow_changes, old.concept_allow_none, old.concept_final_restricted, old.concept_published_at, old.proof_type) then
    raise exception 'concepts_published' using errcode = 'P0001';
  end if;
  return new;
end; $$;
create trigger guard_concepts before update on public.proof_packages for each row execute function private.guard_concept_settings();

create or replace function private.reject_concept_package_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.proof_packages where id = new.proof_package_id and proof_type = 'concept_selection') then
    raise exception 'concept_selection_is_not_approval' using errcode = 'P0001',
      hint = 'Concept selections cannot be approved. Develop the chosen concept into an artwork proof first.';
  end if;
  return new;
end; $$;
create trigger no_concept_versions before insert on public.artwork_versions for each row execute function private.reject_concept_package_version();
create trigger no_concept_approvals before insert on public.artwork_approvals for each row execute function private.reject_concept_package_version();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['design_concepts', 'design_concept_files', 'concept_responses', 'concept_response_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant insert (proof_package_id, label, title, description, rationale, reference_note, sort_order), update (title, description, rationale, reference_note, sort_order), delete
  on public.design_concepts to authenticated;
grant insert (concept_id, file_id, sort_order), delete on public.design_concept_files to authenticated;

create or replace function private.concept_visible(p_package uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.proof_packages p
                  where p.id = p_package and p.concept_published_at is not null and private.can_access_project(p.project_id));
$$;
revoke execute on function private.concept_visible(uuid) from public, anon;
grant execute on function private.concept_visible(uuid) to authenticated;

create policy design_concepts_select on public.design_concepts for select to authenticated
  using ((select private.is_admin()) or private.concept_visible(proof_package_id));
create policy design_concepts_admin_write on public.design_concepts for insert to authenticated with check ((select private.is_admin()));
create policy design_concepts_admin_update on public.design_concepts for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy design_concepts_admin_delete on public.design_concepts for delete to authenticated using ((select private.is_admin()));
create policy design_concept_files_select on public.design_concept_files for select to authenticated using (
  (select private.is_admin()) or exists (select 1 from public.design_concepts c where c.id = concept_id and private.concept_visible(c.proof_package_id)));
create policy design_concept_files_admin_insert on public.design_concept_files for insert to authenticated with check ((select private.is_admin()));
create policy design_concept_files_admin_delete on public.design_concept_files for delete to authenticated using ((select private.is_admin()));
-- Everyone on the project can see the responses (reviewers compare notes); writes only through the function below.
create policy concept_responses_select on public.concept_responses for select to authenticated
  using ((select private.is_admin()) or private.concept_visible(proof_package_id));
create policy concept_response_items_select on public.concept_response_items for select to authenticated using (
  (select private.is_admin()) or exists (select 1 from public.concept_responses r where r.id = response_id and private.concept_visible(r.proof_package_id)));

-- ---------------------------------------------------------------------------
-- Workflow
-- ---------------------------------------------------------------------------
create or replace function public.publish_concept_review(p_package_id uuid, p_idempotency_key uuid, p_message text default null)
returns public.proof_packages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages;
  v_project public.projects;
  v_payload jsonb;
  v_count integer;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_pkg.proof_type <> 'concept_selection' then raise exception 'not_a_concept_package' using errcode = 'P0001'; end if;
  if v_pkg.concept_published_at is not null then
    if v_pkg.concept_publish_key = p_idempotency_key then return v_pkg; end if;
    raise exception 'concepts_published' using errcode = 'P0001';
  end if;
  if v_pkg.status = 'archived' then raise exception 'package_archived' using errcode = 'P0001'; end if;
  select * into v_project from public.projects where id = v_pkg.project_id;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;
  select count(*) into v_count from public.design_concepts where proof_package_id = v_pkg.id;
  if v_count < 2 then raise exception 'concepts_need_two' using errcode = 'P0001'; end if;
  if exists (select 1 from public.design_concepts c where c.proof_package_id = v_pkg.id
              and not exists (select 1 from public.design_concept_files f where f.concept_id = c.id)) then
    raise exception 'concept_without_files' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.design_concept_files cf join public.design_concepts c on c.id = cf.concept_id
               join public.project_files f on f.id = cf.file_id
              where c.proof_package_id = v_pkg.id and (f.status <> 'available' or f.scan_status <> 'clean')) then
    raise exception 'files_not_ready' using errcode = 'P0001';
  end if;

  update public.proof_packages set concept_published_at = now(), concept_publish_key = p_idempotency_key, status = 'awaiting_client_review'
   where id = v_pkg.id returning * into v_pkg;
  -- Snapshot the exact files presented, and release them to the client.
  perform set_config('app.concept_publishing', v_pkg.id::text, true);
  update public.design_concept_files cf set original_filename = f.original_filename, size_bytes = f.size_bytes, sha256 = f.sha256
    from public.project_files f, public.design_concepts c
   where f.id = cf.file_id and c.id = cf.concept_id and c.proof_package_id = v_pkg.id;
  perform set_config('app.concept_publishing', '', true);
  update public.project_files f set client_visible = true, visibility_changed_by = auth.uid(), visibility_changed_at = now()
    from public.design_concept_files cf join public.design_concepts c on c.id = cf.concept_id
   where cf.file_id = f.id and c.proof_package_id = v_pkg.id and not f.client_visible;

  v_payload := jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id,
    'package_title', v_pkg.title, 'concepts', v_count, 'message', left(nullif(btrim(coalesce(p_message, '')), ''), 300));
  perform private.log_activity('concepts.published', 'proof_packages', v_pkg.id::text, v_pkg.organisation_id, v_project.id,
    v_payload - 'project_title' - 'message', true);
  if exists (select 1 from public.proof_package_reviewers where proof_package_id = v_pkg.id) then
    perform private.notify_user(r.user_id, 'concepts.published', 'client_concepts_ready', v_pkg.organisation_id, v_project.id, v_payload,
              'concepts.published:' || v_pkg.id::text || ':' || r.user_id::text)
       from public.proof_package_reviewers r
       join public.organisation_memberships m on m.organisation_id = r.organisation_id and m.user_id = r.user_id and m.status = 'active'
      where r.proof_package_id = v_pkg.id
        and (m.role = 'client_manager' or exists (select 1 from public.project_memberships pm where pm.project_id = v_project.id and pm.user_id = r.user_id));
  else
    perform private.notify_project_clients(v_project.id, 'concepts.published', 'client_concepts_ready', v_payload, 'concepts.published:' || v_pkg.id::text);
  end if;
  return v_pkg;
end;
$$;

-- May this user make the FINAL selection on this package?
create or replace function private.can_select_final_concept(p_package uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.proof_packages p
     where p.id = p_package and private.can_access_project(p.project_id)
       and (not p.concept_final_restricted or exists (
             select 1 from public.artwork_approval_permissions ap
               join public.organisation_memberships m on m.organisation_id = ap.organisation_id and m.user_id = ap.user_id and m.status = 'active'
              where ap.organisation_id = p.organisation_id and ap.user_id = p_user and ap.revoked_at is null
                and (ap.project_id is null or ap.project_id = p.project_id)
                and (ap.proof_package_id is null or ap.proof_package_id = p.id))));
$$;
revoke execute on function private.can_select_final_concept(uuid, uuid) from public, anon;
grant execute on function private.can_select_final_concept(uuid, uuid) to authenticated;

-- p_items: [{"concept_id": "…", "preferred": true, "rank": 1, "likes": "…", "dislikes": "…", "changes": "…"}, …]
create or replace function public.submit_concept_response(
  p_package_id uuid,
  p_kind text,
  p_items jsonb,
  p_idempotency_key uuid,
  p_none_suitable boolean default false,
  p_reason text default null,
  p_combination_note text default null
) returns public.concept_responses
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_pkg public.proof_packages;
  v_project public.projects;
  v_existing public.concept_responses;
  v_result public.concept_responses;
  v_prev uuid;
  i jsonb;
  v_preferred integer := 0;
  v_ranks integer[] := '{}';
  v_seen uuid[] := '{}';
  v_concept uuid;
  v_rank integer;
  v_text_count integer := 0;
  v_name text;
begin
  if v_uid is null or not private.session_ok() or private.is_admin() then raise exception 'concept_not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;
  if p_kind not in ('preference', 'final') then raise exception 'concept_invalid' using errcode = '22023'; end if;
  if p_items is null then p_items := '[]'::jsonb; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 26 then raise exception 'concept_invalid' using errcode = '22023'; end if;

  select * into v_pkg from public.proof_packages where id = p_package_id;
  if not found or not private.concept_visible(p_package_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Serialise responses on this package; a retry returns the first result.
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  select * into v_existing from public.concept_responses where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.submitted_by <> v_uid or v_existing.proof_package_id <> p_package_id then raise exception 'idempotency_key_reused' using errcode = '22023'; end if;
    return v_existing;
  end if;
  -- Closed once archived, or once Red Cherry has developed a concept into a proof.
  if v_pkg.status = 'archived' or v_pkg.concept_closed_at is not null then
    raise exception 'concept_review_closed' using errcode = 'P0001';
  end if;
  select * into v_project from public.projects where id = v_pkg.project_id;
  if v_project.status in ('archived', 'completed', 'declined') then raise exception 'concept_review_closed' using errcode = 'P0001'; end if;
  if p_kind = 'final' and not private.can_select_final_concept(v_pkg.id, v_uid) then raise exception 'concept_final_not_authorised' using errcode = '42501'; end if;

  -- Validate every item against the package's settings.
  for i in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(i) <> 'object' then raise exception 'concept_invalid' using errcode = '22023'; end if;
    begin v_concept := (i ->> 'concept_id')::uuid; exception when others then raise exception 'concept_invalid' using errcode = '22023'; end;
    if v_concept = any (v_seen) or not exists (select 1 from public.design_concepts where id = v_concept and proof_package_id = v_pkg.id) then
      raise exception 'concept_invalid' using errcode = '22023';
    end if;
    v_seen := v_seen || v_concept;
    if coalesce((i ->> 'preferred')::boolean, false) then v_preferred := v_preferred + 1; end if;
    if i ? 'rank' and i ->> 'rank' is not null then
      if not v_pkg.concept_allow_ranking then raise exception 'concept_ranking_not_allowed' using errcode = 'P0001'; end if;
      v_rank := (i ->> 'rank')::integer;
      if v_rank < 1 or v_rank > 26 or v_rank = any (v_ranks) then raise exception 'concept_rank_invalid' using errcode = 'P0001'; end if;
      v_ranks := v_ranks || v_rank;
    end if;
    if nullif(btrim(coalesce(i ->> 'changes', '')), '') is not null and not v_pkg.concept_allow_changes then
      raise exception 'concept_changes_not_allowed' using errcode = 'P0001';
    end if;
    if nullif(btrim(coalesce(i ->> 'likes', '')) || btrim(coalesce(i ->> 'dislikes', '')) || btrim(coalesce(i ->> 'changes', '')), '') is not null then
      v_text_count := v_text_count + 1;
    end if;
  end loop;
  if p_none_suitable then
    if not v_pkg.concept_allow_none then raise exception 'concept_none_not_allowed' using errcode = 'P0001'; end if;
    if v_preferred > 0 then raise exception 'concept_none_with_preference' using errcode = 'P0001'; end if;
  else
    if v_preferred = 0 then raise exception 'concept_choose_one' using errcode = 'P0001'; end if;
    if v_preferred > 1 and not v_pkg.concept_allow_multiple then raise exception 'concept_only_one' using errcode = 'P0001'; end if;
  end if;

  select id into v_prev from public.concept_responses
   where proof_package_id = v_pkg.id and submitted_by = v_uid and kind = p_kind order by created_at desc limit 1;
  insert into public.concept_responses (organisation_id, project_id, proof_package_id, submitted_by, kind, none_suitable, reason, combination_note, supersedes_id, idempotency_key)
  values (v_pkg.organisation_id, v_pkg.project_id, v_pkg.id, v_uid, p_kind, coalesce(p_none_suitable, false),
          left(nullif(btrim(coalesce(p_reason, '')), ''), 4000), left(nullif(btrim(coalesce(p_combination_note, '')), ''), 4000), v_prev, p_idempotency_key)
  returning * into v_result;
  insert into public.concept_response_items (response_id, organisation_id, concept_id, preferred, rank, likes, dislikes, changes)
  select v_result.id, v_result.organisation_id, (x ->> 'concept_id')::uuid, coalesce((x ->> 'preferred')::boolean, false),
         (x ->> 'rank')::integer,
         left(nullif(btrim(coalesce(x ->> 'likes', '')), ''), 2000), left(nullif(btrim(coalesce(x ->> 'dislikes', '')), ''), 2000),
         left(nullif(btrim(coalesce(x ->> 'changes', '')), ''), 2000)
    from jsonb_array_elements(p_items) x;

  if p_kind = 'final' then
    update public.proof_packages
       set selected_response_id = v_result.id,
           status = case when v_result.none_suitable then 'changes_requested'::public.proof_status else 'direction_selected'::public.proof_status end
     where id = v_pkg.id;
  end if;

  select coalesce(nullif(full_name, ''), email) into v_name from public.profiles where id = v_uid;
  perform private.log_activity(case when p_kind = 'final' then 'concepts.selected' else 'concepts.preference' end, 'concept_responses', v_result.id::text,
    v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('proof_package_id', v_pkg.id, 'none_suitable', v_result.none_suitable, 'replaces', v_prev,
      'preferred', (select coalesce(jsonb_agg(c.label order by ri.rank nulls last, c.label), '[]'::jsonb)
                      from public.concept_response_items ri join public.design_concepts c on c.id = ri.concept_id
                     where ri.response_id = v_result.id and ri.preferred)), true);
  perform private.notify_admins('concepts.response', 'admin_concept_response', v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id, 'package_title', v_pkg.title,
      'kind', p_kind, 'none_suitable', v_result.none_suitable, 'author_name', v_name, 'changed', v_prev is not null,
      'organisation_name', (select name from public.organisations where id = v_pkg.organisation_id),
      'preferred', (select coalesce(string_agg('Concept ' || c.label || ' — ' || c.title, ', ' order by ri.rank nulls last, c.label), '')
                      from public.concept_response_items ri join public.design_concepts c on c.id = ri.concept_id
                     where ri.response_id = v_result.id and ri.preferred),
      'comments', v_text_count + case when v_result.reason is not null or v_result.combination_note is not null then 1 else 0 end),
    'concept-response:' || v_result.id::text);
  return v_result;
end;
$$;

-- Red Cherry develops a concept into a normal versioned artwork proof (a new package with a draft version 1).
create or replace function public.develop_concept(p_concept_id uuid, p_title text default null)
returns public.proof_packages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_c public.design_concepts;
  v_src public.proof_packages;
  v_new public.proof_packages;
  v_ver public.artwork_versions;
  f record;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_c from public.design_concepts where id = p_concept_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_src from public.proof_packages where id = v_c.proof_package_id for update;
  if v_src.concept_published_at is null then raise exception 'concepts_not_published' using errcode = 'P0001'; end if;
  select * into v_new from public.proof_packages where developed_from_concept_id = v_c.id;
  if found then return v_new; end if;   -- already developed: idempotent

  v_new := public.create_proof_package(v_c.project_id, coalesce(nullif(btrim(coalesce(p_title, '')), ''), v_src.title || ' — Concept ' || v_c.label || ': ' || v_c.title),
             coalesce(v_c.description, null), 'artwork');
  update public.proof_packages set developed_from_concept_id = v_c.id where id = v_new.id returning * into v_new;
  update public.proof_packages set concept_closed_at = coalesce(concept_closed_at, now()) where id = v_src.id;
  v_ver := public.save_draft_version(v_new.id);
  for f in select file_id from public.design_concept_files where concept_id = v_c.id order by sort_order, original_filename loop
    perform public.add_version_file(v_ver.id, f.file_id);
  end loop;
  perform private.log_activity('concepts.developed', 'proof_packages', v_new.id::text, v_new.organisation_id, v_new.project_id,
    jsonb_build_object('concept_id', v_c.id, 'concept_label', v_c.label, 'from_package_id', v_src.id), false);
  return v_new;
end;
$$;

revoke execute on function public.publish_concept_review(uuid, uuid, text), public.submit_concept_response(uuid, text, jsonb, uuid, boolean, text, text),
  public.develop_concept(uuid, text) from public, anon;
grant execute on function public.publish_concept_review(uuid, uuid, text), public.submit_concept_response(uuid, text, jsonb, uuid, boolean, text, text),
  public.develop_concept(uuid, text) to authenticated;
