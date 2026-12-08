-- Enhancement E2c (spec v1.5 §6) — duplicate a previous job request.
--
-- "Request similar work" creates a NEW DRAFT from an earlier request or
-- project. It copies the category, reusable written answers and template
-- answers, re-checks Brand Hub references (current version of assets the
-- person can still see), and optionally the mood board and supporting files —
-- by REFERENCE, never by copying stored files.
-- Never copied: status, deadlines, approvals, internal notes, prices,
-- notifications or permissions. Dates and quantities are flagged for review.
-- Nothing is sent to Red Cherry until the client explicitly submits.
-- Red Cherry can also start a repeat PROJECT from a previous one.

alter table public.job_requests
  add column duplicated_from_request_id uuid references public.job_requests (id),
  add column duplicated_from_project_id uuid references public.projects (id),
  add column review_keys text[] not null default '{}';
alter table public.projects add column repeat_of_project_id uuid references public.projects (id);

-- Earlier supporting files reused by a new request (no copy of the stored object).
create table public.job_request_file_references (
  job_request_id  uuid not null references public.job_requests (id),
  organisation_id uuid not null,
  file_id         uuid not null,
  added_by        uuid default auth.uid() references public.profiles (id),
  created_at      timestamptz not null default now(),
  primary key (job_request_id, file_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
create trigger audit after insert or delete on public.job_request_file_references for each row execute function private.audit_row();
alter table public.job_request_file_references enable row level security;
alter table public.job_request_file_references force row level security;
grant all on public.job_request_file_references to service_role;
grant select on public.job_request_file_references to authenticated;
create policy request_file_refs_select on public.job_request_file_references for select to authenticated
  using (private.can_access_job_request(job_request_id));

-- Reused files are visible to people who can see the new request (and its mood board).
create policy project_files_reuse_select on public.project_files for select to authenticated using (
  project_files.status = 'available' and (
    exists (select 1 from public.job_request_file_references r where r.file_id = project_files.id and private.can_access_job_request(r.job_request_id))
    or exists (select 1 from public.moodboard_items i where i.project_file_id = project_files.id and i.removed_at is null
                and private.can_view_moodboard(i.moodboard_id))));

-- Answers to file questions may point at reused files.
create or replace function private.clean_brief_answer(p_field jsonb, p_value jsonb, p_request uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_type text := p_field ->> 'type';
  v_text text;
  v_opts jsonb := coalesce(p_field -> 'options', '[]'::jsonb);
begin
  if p_value is null or p_value = 'null'::jsonb then return null; end if;
  if v_type in ('heading', 'explanation') then return null; end if;
  if v_type in ('short_text', 'long_text', 'date', 'dropdown', 'url', 'colour', 'number') then
    if jsonb_typeof(p_value) not in ('string', 'number') then raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label'; end if;
    v_text := btrim(p_value #>> '{}');
    if v_text = '' then return null; end if;
    if (v_type = 'short_text' and char_length(v_text) > 500) or char_length(v_text) > 10000
       or (v_type = 'number' and v_text !~ '^-?\d{1,12}(\.\d{1,4})?$')
       or (v_type = 'date' and v_text !~ '^\d{4}-\d{2}-\d{2}$')
       or (v_type = 'dropdown' and not (v_opts ? v_text))
       or (v_type = 'url' and (v_text !~ '^https?://[^\s<>"''`\\]+$' or char_length(v_text) > 2000))
       or (v_type = 'colour' and v_text !~ '^#[0-9A-Fa-f]{6}$') then
      raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label';
    end if;
    if v_type = 'date' then perform v_text::date; end if;
    return to_jsonb(v_text);
  elsif v_type = 'checkbox' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label'; end if;
    return p_value;
  elsif v_type = 'multiple_choice' then
    if jsonb_typeof(p_value) <> 'array' or exists (select 1 from jsonb_array_elements(p_value) x where not (v_opts @> jsonb_build_array(x))) then
      raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label';
    end if;
    return case when jsonb_array_length(p_value) = 0 then null else p_value end;
  elsif v_type = 'file_upload' then
    -- The request's own attachments only.
    if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 20 or exists (
         select 1 from jsonb_array_elements_text(p_value) x
          where not exists (select 1 from public.project_files f where f.id::text = x and f.job_request_id = p_request
                              and f.category = 'request_attachment' and f.status not in ('deleted', 'rejected'))
            and not exists (select 1 from public.job_request_file_references r where r.job_request_id = p_request and r.file_id::text = x)) then
      raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label';
    end if;
    return case when jsonb_array_length(p_value) = 0 then null else p_value end;
  end if;
  return null;
end;
$$;

create or replace function public.duplicate_job_request(
  p_source_request_id uuid default null, p_source_project_id uuid default null, p_copy_moodboard boolean default true,
  p_copy_files boolean default true, p_idempotency_key uuid default null
) returns public.job_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_src public.job_requests;
  v_project public.projects;
  v_new public.job_requests;
  v_org uuid;
  v_version uuid;
  v_fields jsonb;
  v_answers jsonb := '{}'::jsonb;
  v_src_answers jsonb;
  v_review text[] := '{}';
  f jsonb;
  v_val jsonb;
  v_board uuid;
  v_new_board uuid;
  r record;
begin
  if v_uid is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;
  select * into v_new from public.job_requests where idempotency_key = p_idempotency_key;
  if found then
    if v_new.submitted_by <> v_uid then raise exception 'idempotency_key_reused' using errcode = '22023'; end if;
    return v_new;
  end if;
  if (p_source_request_id is null) = (p_source_project_id is null) then raise exception 'source_required' using errcode = '22023'; end if;

  if p_source_project_id is not null then
    select * into v_project from public.projects where id = p_source_project_id;
    if not found or not private.can_access_project(v_project.id) then raise exception 'not_authorised' using errcode = '42501'; end if;
    v_org := v_project.organisation_id;
    select * into v_src from public.job_requests where id = v_project.source_job_request_id;
  else
    select * into v_src from public.job_requests where id = p_source_request_id;
    if not found or v_src.status = 'draft' or not private.can_access_job_request(v_src.id) then raise exception 'not_authorised' using errcode = '42501'; end if;
    v_org := v_src.organisation_id;
  end if;
  -- Job requests are created by the organisation's managers (Stage 2 rule); Red Cherry uses repeat_project().
  if private.is_admin() or not private.is_org_manager(v_org) then raise exception 'not_authorised' using errcode = '42501'; end if;

  insert into public.job_requests (
    organisation_id, submitted_by, title, idempotency_key, category_id, deliverables, intended_use, additional_notes, briefing_method,
    description, preferred_colours, avoid_colours, style_keywords, typography_aesthetic, desired_feeling, dislikes,
    duplicated_from_request_id, duplicated_from_project_id)
  values (
    v_org, v_uid, left(coalesce(v_src.title, v_project.title) || ' (repeat)', 200), p_idempotency_key,
    (select c.id from public.project_categories c where c.id = coalesce(v_src.category_id, v_project.category_id) and c.is_active),
    v_src.deliverables, v_src.intended_use, v_src.additional_notes, coalesce(v_src.briefing_method, 'written'),
    coalesce(v_src.description, v_project.description),
    v_src.preferred_colours, v_src.avoid_colours, v_src.style_keywords, v_src.typography_aesthetic, v_src.desired_feeling, v_src.dislikes,
    case when p_source_project_id is null then v_src.id end, p_source_project_id)
  returning * into v_new;
  v_review := array['deliverables'];   -- quantities usually live here

  -- Supporting files, by reference (only files the requester could see).
  if p_copy_files and v_src.id is not null then
    insert into public.job_request_file_references (job_request_id, organisation_id, file_id)
    select v_new.id, v_org, pf.id from public.project_files pf
     where pf.job_request_id = v_src.id and pf.category = 'request_attachment' and pf.status = 'available' and pf.client_visible
    union
    select v_new.id, v_org, jr.file_id from public.job_request_file_references jr join public.project_files pf on pf.id = jr.file_id
     where jr.job_request_id = v_src.id and pf.status = 'available'
    on conflict do nothing;
  end if;

  -- Template answers: new requests use the LATEST published template; answers carried over by question key.
  v_version := private.default_template_version(v_new.category_id);
  if v_src.brief_template_version_id is not null then
    select t.current_version_id into v_version from public.brief_templates t
      join public.brief_template_versions v on v.template_id = t.id
     where v.id = v_src.brief_template_version_id and t.status = 'published'
       and (t.is_fallback or exists (select 1 from public.brief_template_categories c where c.template_id = t.id and c.category_id = v_new.category_id));
    v_version := coalesce(v_version, private.default_template_version(v_new.category_id));
  end if;
  select answers into v_src_answers from public.job_request_brief_responses where job_request_id = v_src.id;
  if v_version is not null then
    select fields into v_fields from public.brief_template_versions where id = v_version;
    for f in select * from jsonb_array_elements(v_fields) loop
      continue when f ->> 'type' = 'file_upload' and not p_copy_files;
      begin
        v_val := private.clean_brief_answer(f, coalesce(v_src_answers, '{}'::jsonb) -> (f ->> 'key'), v_new.id);
      exception when others then v_val := null;   -- an answer no longer valid is simply left blank
      end;
      if v_val is not null then
        v_answers := v_answers || jsonb_build_object(f ->> 'key', v_val);
        if f ->> 'type' in ('date', 'number') then v_review := v_review || (f ->> 'key'); end if;
      end if;
    end loop;
    update public.job_requests set brief_template_version_id = v_version where id = v_new.id;
    insert into public.job_request_brief_responses (job_request_id, organisation_id, template_version_id, answers)
    values (v_new.id, v_org, v_version, v_answers);
  end if;
  update public.job_requests set review_keys = v_review where id = v_new.id returning * into v_new;

  -- Brand Hub: the CURRENT version of each asset the person can still see.
  for r in select distinct a.id as asset_id, a.current_version_id
             from public.project_brand_asset_references x
             join public.brand_asset_versions v on v.id = x.asset_version_id
             join public.brand_assets a on a.id = v.asset_id
            where (x.job_request_id = v_src.id or x.project_id = p_source_project_id)
              and a.status <> 'archived' and a.current_version_id is not null and private.can_view_brand(a.brand_profile_id) loop
    insert into public.project_brand_asset_references (organisation_id, asset_version_id, job_request_id)
    values (v_org, r.current_version_id, v_new.id) on conflict do nothing;
  end loop;

  -- Mood board (optional): links and the same image files, as a new draft board.
  if p_copy_moodboard then
    select id into v_board from public.project_moodboards
     where (job_request_id = v_src.id) or (p_source_project_id is not null and project_id = p_source_project_id)
     order by created_at limit 1;
    if v_board is not null then
      insert into public.project_moodboards (organisation_id, job_request_id, title, description, created_by)
      select v_org, v_new.id, title, description, v_uid from public.project_moodboards where id = v_board
      returning id into v_new_board;
      insert into public.moodboard_items (organisation_id, moodboard_id, item_type, project_file_id, external_url, caption, likes_notes, dislikes_notes, sort_order, created_by)
      select v_org, v_new_board, i.item_type, i.project_file_id, i.external_url, i.caption, i.likes_notes, i.dislikes_notes, i.sort_order, v_uid
        from public.moodboard_items i
        left join public.project_files pf on pf.id = i.project_file_id
       where i.moodboard_id = v_board and i.removed_at is null and (i.project_file_id is null or pf.status = 'available');
    end if;
  end if;

  perform private.log_activity('job_request.duplicated', 'job_requests', v_new.id::text, v_org, null,
    jsonb_build_object('title', v_new.title, 'from_request', v_new.duplicated_from_request_id, 'from_project', v_new.duplicated_from_project_id,
                       'moodboard', p_copy_moodboard, 'files', p_copy_files));
  return v_new;
end;
$$;

create or replace function public.remove_request_file_reference(p_job_request_id uuid, p_file_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_req public.job_requests;
begin
  select * into v_req from public.job_requests where id = p_job_request_id;
  if not found or v_req.status <> 'draft' or not (v_req.submitted_by = auth.uid() or private.is_org_manager(v_req.organisation_id)) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  delete from public.job_request_file_references where job_request_id = v_req.id and file_id = p_file_id;
end;
$$;

-- Red Cherry: start a repeat PROJECT from a previous one. Copies the brief and
-- the current versions of its Brand Hub assets; nothing historical.
create or replace function public.repeat_project(p_project_id uuid, p_title text)
returns public.projects
language plpgsql security definer
set search_path = ''
as $$
declare
  v_src public.projects;
  v_new public.projects;
  r record;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_src from public.projects where id = p_project_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.projects (organisation_id, title, description, creative_brief, category_id, priority, status, assigned_admin_id,
                               created_by, repeat_of_project_id, client_signoff_required)
  values (v_src.organisation_id, left(coalesce(nullif(btrim(p_title), ''), v_src.title || ' (repeat)'), 200), v_src.description, v_src.creative_brief,
          v_src.category_id, 'normal', 'new_request', v_src.assigned_admin_id, auth.uid(), v_src.id, v_src.client_signoff_required)
  returning * into v_new;
  for r in select distinct a.current_version_id
             from public.project_brand_asset_references x
             join public.brand_asset_versions v on v.id = x.asset_version_id
             join public.brand_assets a on a.id = v.asset_id
            where (x.project_id = v_src.id or x.job_request_id = v_src.source_job_request_id)
              and a.status <> 'archived' and a.current_version_id is not null loop
    insert into public.project_brand_asset_references (organisation_id, asset_version_id, project_id)
    values (v_src.organisation_id, r.current_version_id, v_new.id) on conflict do nothing;
  end loop;
  perform private.log_activity('project.repeated', 'projects', v_new.id::text, v_new.organisation_id, v_new.id,
    jsonb_build_object('from_project', v_src.id, 'from_title', v_src.title), false);
  return v_new;
end;
$$;

revoke execute on function public.duplicate_job_request(uuid, uuid, boolean, boolean, uuid), public.remove_request_file_reference(uuid, uuid),
  public.repeat_project(uuid, text) from public, anon;
grant execute on function public.duplicate_job_request(uuid, uuid, boolean, boolean, uuid), public.remove_request_file_reference(uuid, uuid),
  public.repeat_project(uuid, text) to authenticated;

-- Files reused elsewhere cannot be deleted (extends the E2a guard).
create or replace function private.guard_file_in_use()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'deleted' and old.status <> 'deleted' and (
       exists (select 1 from public.brand_asset_versions where file_id = old.id)
    or exists (select 1 from public.artwork_approval_files where file_id = old.id)
    or exists (select 1 from public.package_final_files where file_id = old.id)
    or exists (select 1 from public.job_request_file_references where file_id = old.id)
    or exists (select 1 from public.moodboard_items i join public.project_moodboards b on b.id = i.moodboard_id
                where i.project_file_id = old.id and i.removed_at is null
                  and (b.job_request_id is distinct from old.job_request_id or b.project_id is distinct from old.project_id))) then
    raise exception 'file_in_use' using errcode = '42501', hint = 'This file is part of the Brand Hub or an approval record.';
  end if;
  return new;
end;
$$;

-- The submitted snapshot records where a repeat came from and the reused files.
create or replace function private.request_snapshot(p_request uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'request', to_jsonb(j) - 'submitted_snapshot',
    'category', (select name from public.project_categories c where c.id = j.category_id),
    'attachments', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.original_filename,
                                'size_bytes', f.size_bytes, 'category', f.category) order by f.created_at)
                               from public.project_files f
                              where f.job_request_id = j.id and f.status <> 'deleted' and f.category <> 'moodboard_image'), '[]'::jsonb),
    'moodboard', (select jsonb_build_object('id', b.id, 'title', b.title, 'description', b.description,
                    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'type', i.item_type, 'file_id', i.project_file_id,
                               'url', i.external_url, 'caption', i.caption, 'likes', i.likes_notes, 'dislikes', i.dislikes_notes,
                               'sort_order', i.sort_order) order by i.sort_order, i.created_at)
                             from public.moodboard_items i where i.moodboard_id = b.id and i.removed_at is null), '[]'::jsonb))
                    from public.project_moodboards b where b.job_request_id = j.id),
    'brand_assets', coalesce((select jsonb_agg(jsonb_build_object('asset_id', a.id, 'title', a.title, 'section', a.section,
                               'asset_version_id', v.id, 'version_number', v.version_number, 'file_id', v.file_id,
                               'filename', f.original_filename, 'sha256', f.sha256) order by r.created_at)
                             from public.project_brand_asset_references r
                             join public.brand_asset_versions v on v.id = r.asset_version_id
                             join public.brand_assets a on a.id = v.asset_id
                             join public.project_files f on f.id = v.file_id
                            where r.job_request_id = j.id), '[]'::jsonb),
    'brief', (select jsonb_build_object('template_id', v.template_id, 'template_version_id', v.id, 'template_name', v.name,
                                        'version_number', v.version_number, 'questions', v.fields,
                                        'answers', coalesce((select a.answers from public.job_request_brief_responses a where a.job_request_id = j.id), '{}'::jsonb))
                from public.brief_template_versions v where v.id = j.brief_template_version_id),
    'duplicated_from', case when j.duplicated_from_request_id is not null or j.duplicated_from_project_id is not null then
                         jsonb_build_object('request_id', j.duplicated_from_request_id, 'project_id', j.duplicated_from_project_id) end,
    'referenced_files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'filename', f.original_filename, 'size_bytes', f.size_bytes) order by f.original_filename)
                                    from public.job_request_file_references r join public.project_files f on f.id = r.file_id
                                   where r.job_request_id = j.id), '[]'::jsonb),
    'captured_at', now())
  from public.job_requests j where j.id = p_request;
$$;
