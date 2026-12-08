-- Enhancement E3d — version comparison, "what changed" summaries and private PDF page previews.
-- Additive only.

-- ---------------------------------------------------------------------------
-- "What changed in this version" — written while the version is a draft,
-- frozen once published (like the notes).
-- ---------------------------------------------------------------------------
alter table public.artwork_versions
  add column change_summary text check (char_length(change_summary) <= 2000);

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
      new.preview_url, new.deployment_ref, new.source_revision, new.client_checklist_version_id, new.internal_checklist_version_id,
      new.change_summary)
     is distinct from
     (old.proof_package_id, old.organisation_id, old.project_id, old.version_number, old.file_id, old.notes,
      old.created_by, old.created_at, old.published_at, old.published_by, old.requested_review_date, old.publish_key,
      old.preview_url, old.deployment_ref, old.source_revision, old.client_checklist_version_id, old.internal_checklist_version_id,
      old.change_summary) then
    raise exception 'published_artwork_is_immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'published' and new.status in ('superseded', 'withdrawn')) then
    raise exception 'invalid_version_transition' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function public.set_version_change_summary(p_version_id uuid, p_summary text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ver public.artwork_versions;
  v_text text := nullif(btrim(coalesce(p_summary, '')), '');
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_ver from public.artwork_versions where id = p_version_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_ver.status <> 'draft' then raise exception 'published_artwork_is_immutable' using errcode = '42501'; end if;
  if char_length(v_text) > 2000 then raise exception 'change_summary_too_long' using errcode = '22023'; end if;
  update public.artwork_versions set change_summary = v_text where id = p_version_id;
end;
$$;
revoke execute on function public.set_version_change_summary(uuid, text) from public, anon;
grant execute on function public.set_version_change_summary(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- PDF page previews. The scan worker renders the first pages of released
-- proof PDFs into PNG images stored privately in project-files under
-- previews/<file id>/. Clients never read storage directly: the portal issues
-- short-lived signed links after checking access as the user.
-- ---------------------------------------------------------------------------
create table public.file_previews (
  file_id          uuid primary key,
  organisation_id  uuid not null,
  status           text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed', 'unsupported')),
  attempts         integer not null default 0 check (attempts >= 0),
  claimed_at       timestamptz,
  page_count       integer check (page_count >= 0),
  pages_rendered   integer not null default 0 check (pages_rendered >= 0),
  detail           text check (char_length(detail) <= 500),
  updated_at       timestamptz not null default now(),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);

create table public.file_preview_pages (
  file_id          uuid not null references public.file_previews (file_id),
  organisation_id  uuid not null,
  page_number      integer not null check (page_number between 1 and 1000),
  object_path      text not null check (object_path like 'previews/%'),
  width            integer check (width > 0),
  height           integer check (height > 0),
  created_at       timestamptz not null default now(),
  primary key (file_id, page_number),
  unique (object_path),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);

alter table public.file_previews enable row level security;
alter table public.file_previews force row level security;
alter table public.file_preview_pages enable row level security;
alter table public.file_preview_pages force row level security;
grant all on public.file_previews, public.file_preview_pages to service_role;
grant select on public.file_previews, public.file_preview_pages to authenticated;  -- written only by the worker
-- Visible exactly when the underlying file is visible to the caller (project_files RLS applies inside the subquery).
create policy file_previews_select on public.file_previews for select to authenticated
  using (exists (select 1 from public.project_files f where f.id = file_previews.file_id and f.deleted_at is null));
create policy file_preview_pages_select on public.file_preview_pages for select to authenticated
  using (exists (select 1 from public.project_files f where f.id = file_preview_pages.file_id and f.deleted_at is null));

create trigger no_truncate before truncate on public.file_previews for each statement execute function private.reject_mutation();
create trigger no_truncate before truncate on public.file_preview_pages for each statement execute function private.reject_mutation();

/** Worker: queue released proof PDFs that have no preview yet, then claim a batch. */
create or replace function public.claim_files_for_preview(p_limit integer default 3)
returns table (file_id uuid, organisation_id uuid, object_path text, original_filename text)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into public.file_previews (file_id, organisation_id)
  select f.id, f.organisation_id from public.project_files f
   where f.category = 'proof' and f.status = 'available' and f.scan_status = 'clean' and f.bucket = 'project-files'
     and f.deleted_at is null and lower(f.original_filename) like '%.pdf'
     and not exists (select 1 from public.file_previews p where p.file_id = f.id)
  on conflict do nothing;

  return query
  update public.file_previews p
     set status = 'processing', attempts = p.attempts + 1, claimed_at = now(), updated_at = now()
    from public.project_files f
   where p.file_id = f.id
     and p.file_id in (select q.file_id from public.file_previews q
                        where (q.status = 'pending' or (q.status = 'processing' and q.claimed_at < now() - interval '15 minutes'))
                          and q.attempts < 3
                        order by q.updated_at
                        limit greatest(1, least(coalesce(p_limit, 3), 20))
                        for update skip locked)
  returning p.file_id, p.organisation_id, f.object_path, f.original_filename;
end;
$$;

/** Worker: record the outcome. p_pages = [{page, path, width, height}]. */
create or replace function public.record_file_preview(p_file_id uuid, p_status text, p_page_count integer default null,
                                                     p_pages jsonb default '[]'::jsonb, p_detail text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_prev public.file_previews;
  v_page jsonb;
begin
  select * into v_prev from public.file_previews where file_id = p_file_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_status = 'failed' and v_prev.attempts < 3 then p_status := 'pending'; end if;  -- retried later
  if p_status not in ('pending', 'ready', 'failed', 'unsupported') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if p_status = 'ready' then
    delete from public.file_preview_pages where file_id = p_file_id;
    for v_page in select * from jsonb_array_elements(coalesce(p_pages, '[]'::jsonb)) loop
      insert into public.file_preview_pages (file_id, organisation_id, page_number, object_path, width, height)
      values (p_file_id, v_prev.organisation_id, (v_page ->> 'page')::int, v_page ->> 'path',
              nullif(v_page ->> 'width', '')::int, nullif(v_page ->> 'height', '')::int);
    end loop;
  end if;
  update public.file_previews
     set status = p_status, page_count = coalesce(p_page_count, page_count),
         pages_rendered = (select count(*) from public.file_preview_pages where file_id = p_file_id),
         detail = left(p_detail, 500), claimed_at = null, updated_at = now()
   where file_id = p_file_id;
end;
$$;

revoke execute on function public.claim_files_for_preview(integer), public.record_file_preview(uuid, text, integer, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.claim_files_for_preview(integer), public.record_file_preview(uuid, text, integer, jsonb, text)
  to service_role;
