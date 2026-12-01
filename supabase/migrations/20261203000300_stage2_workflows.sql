-- =============================================================================
-- Migration 011 — Stage 2 workflows (SECURITY DEFINER functions + triggers)
--   requests: submit · request info · client reply · accept (idempotent) · decline
--   projects: reserved-status guard · archive dates · last activity · created events
--   files:    upload slot · complete · cancel · scan claim/result · visibility ·
--             download audit · abandoned-upload cleanup
--   discussion: admin alert on client messages
--   mood boards: reorder · send changes (revision snapshot + admin alert)
-- Identity always comes from auth.uid(); every function re-checks permissions.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Audit trigger: ignore bookkeeping columns (prevents last_activity_at loops)
-- ---------------------------------------------------------------------------
create or replace function private.audit_row()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changed jsonb := '{}'::jsonb;
  k text;
  v_org uuid;
  v_project uuid;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at', 'last_activity_at', 'scan_locked_at', 'scan_attempts')
         and (v_new -> k) is distinct from (v_old -> k) then
        v_changed := v_changed || jsonb_build_object(k, jsonb_build_object('from', v_old -> k, 'to', v_new -> k));
      end if;
    end loop;
    if v_changed = '{}'::jsonb then
      return null;
    end if;
  end if;
  v_org := case when tg_table_name = 'organisations' then (v_row ->> 'id')::uuid else (v_row ->> 'organisation_id')::uuid end;
  v_project := case when tg_table_name = 'projects' then (v_row ->> 'id')::uuid else (v_row ->> 'project_id')::uuid end;
  insert into public.activity_events (organisation_id, project_id, actor_id, event_type, entity_type, entity_id, metadata)
  values (v_org, case when tg_op = 'DELETE' and tg_table_name = 'projects' then null else v_project end, auth.uid(),
          tg_table_name || '.' || lower(tg_op), tg_table_name, coalesce(v_row ->> 'id', v_row ->> 'project_id'),
          case tg_op when 'UPDATE' then jsonb_build_object('changes', v_changed)
                     when 'INSERT' then jsonb_build_object('row', v_new) else jsonb_build_object('row', v_old) end);
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notification helpers
-- ---------------------------------------------------------------------------
create or replace function private.notify_user(
  p_user uuid, p_event text, p_template text, p_org uuid, p_project uuid, p_payload jsonb, p_dedupe text
) returns void
language sql security definer
set search_path = ''
as $$
  select private.enqueue_notification(p_event, p_template, p.id, p.email, p_org, p_project, p_payload, p_dedupe)
    from public.profiles p where p.id = p_user and p.status = 'active';
$$;

-- Every active client who can see the project: org managers + assigned members.
create or replace function private.notify_project_clients(
  p_project uuid, p_event text, p_template text, p_payload jsonb, p_dedupe_prefix text, p_exclude uuid default null
) returns void
language sql security definer
set search_path = ''
as $$
  select private.enqueue_notification(p_event, p_template, pr.id, pr.email, pj.organisation_id, pj.id, p_payload,
                                      p_dedupe_prefix || ':' || pr.id::text)
    from public.projects pj
    join public.organisations o on o.id = pj.organisation_id and o.status = 'active'
    join public.organisation_memberships m on m.organisation_id = pj.organisation_id and m.status = 'active'
    join public.profiles pr on pr.id = m.user_id and pr.status = 'active'
   where pj.id = p_project
     and pr.id is distinct from p_exclude
     and (m.role = 'client_manager'
          or exists (select 1 from public.project_memberships pm where pm.project_id = pj.id and pm.user_id = m.user_id));
$$;

-- ---------------------------------------------------------------------------
-- Projects: reserved statuses, archive dates, last activity, created event
-- ---------------------------------------------------------------------------
create or replace function private.guard_project_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if new.status in ('awaiting_client_review', 'changes_requested', 'awaiting_final_approval', 'approved') then
      raise exception 'status_reserved_for_stage3' using errcode = '42501',
        hint = 'Proof review and approval statuses are set by the artwork workflow (Stage 3).';
    end if;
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
create trigger guard_write before insert or update on public.projects
  for each row execute function private.guard_project_write();

create or replace function private.touch_project_activity()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.project_id is not null then
    update public.projects set last_activity_at = new.created_at
     where id = new.project_id and last_activity_at < new.created_at;
  end if;
  return null;
end;
$$;
create trigger touch_project after insert on public.activity_events
  for each row execute function private.touch_project_activity();

-- Projects created directly by an admin: client-visible event + client email.
-- (Projects created by accepting a request are announced by accept_job_request.)
create or replace function private.on_project_created()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.source_job_request_id is null then
    perform private.log_activity('project.created', 'projects', new.id::text, new.organisation_id, new.id,
      jsonb_build_object('title', new.title), true);
    perform private.notify_project_clients(new.id, 'project.created', 'client_project_created',
      jsonb_build_object('project_id', new.id, 'project_title', new.title, 'project_reference', new.reference),
      'project_created:' || new.id::text);
  end if;
  return null;
end;
$$;
create trigger created_event after insert on public.projects
  for each row execute function private.on_project_created();

create or replace function private.on_project_status_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform private.log_activity('project.status_changed', 'projects', new.id::text, new.organisation_id, new.id,
    jsonb_build_object('from', old.status, 'to', new.status), true);
  return null;
end;
$$;
create trigger status_activity after update of status on public.projects
  for each row when (old.status is distinct from new.status)
  execute function private.on_project_status_change();

-- ---------------------------------------------------------------------------
-- Job requests
-- ---------------------------------------------------------------------------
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
    'captured_at', now())
  from public.job_requests j where j.id = p_request;
$$;

create or replace function public.submit_job_request(p_job_request_id uuid)
returns public.job_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.job_requests;
  v_org_name text;
  v_items integer := 0;
  v_board uuid;
  v_category text;
begin
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found or v_req.submitted_by <> v_uid or not private.is_org_manager(v_req.organisation_id) then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;
  if v_req.status <> 'draft' then
    if v_req.submitted_at is not null then
      return v_req;  -- idempotent: a double-click or retry never submits twice
    end if;
    raise exception 'request_not_draft' using errcode = 'P0001';
  end if;

  select b.id, count(i.id) filter (where i.removed_at is null)
    into v_board, v_items
    from public.project_moodboards b left join public.moodboard_items i on i.moodboard_id = b.id
   where b.job_request_id = v_req.id group by b.id;
  v_items := coalesce(v_items, 0);

  if char_length(coalesce(trim(v_req.title), '')) < 2 then raise exception 'request_title_required' using errcode = 'P0001'; end if;
  if v_req.category_id is null then raise exception 'request_category_required' using errcode = 'P0001'; end if;
  if char_length(coalesce(trim(v_req.deliverables), '')) < 2 then raise exception 'request_deliverables_required' using errcode = 'P0001'; end if;
  if char_length(coalesce(trim(v_req.intended_use), '')) < 2 then raise exception 'request_purpose_required' using errcode = 'P0001'; end if;
  if v_req.briefing_method in ('written', 'both') and char_length(coalesce(trim(v_req.description), '')) < 30 then
    raise exception 'request_written_brief_required' using errcode = 'P0001';
  end if;
  if v_req.briefing_method in ('moodboard', 'both') and v_items < 1 then
    raise exception 'request_moodboard_item_required' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.project_files f where f.job_request_id = v_req.id and f.status = 'pending_upload') then
    raise exception 'request_uploads_incomplete' using errcode = 'P0001';
  end if;

  update public.job_requests
     set status = 'submitted', submitted_at = now(), submitted_snapshot = private.request_snapshot(v_req.id)
   where id = v_req.id returning * into v_req;
  update public.project_moodboards set status = 'submitted', submitted_at = now() where id = v_board;

  select name into v_org_name from public.organisations where id = v_req.organisation_id;
  select name into v_category from public.project_categories where id = v_req.category_id;

  perform private.log_activity('job_request.submitted', 'job_requests', v_req.id::text, v_req.organisation_id, null,
    jsonb_build_object('title', v_req.title, 'briefing_method', v_req.briefing_method, 'moodboard_items', v_items));
  perform private.notify_admins('job_request.submitted', 'admin_new_job_request', v_req.organisation_id, null,
    jsonb_build_object('job_request_id', v_req.id, 'title', v_req.title, 'organisation_name', v_org_name,
                       'category', v_category, 'briefing_method', v_req.briefing_method, 'moodboard_items', v_items,
                       'preferred_deadline', v_req.preferred_deadline,
                       'attachments', (select count(*) from public.project_files f
                                        where f.job_request_id = v_req.id and f.status <> 'deleted' and f.category <> 'moodboard_image')),
    'job_request:' || v_req.id::text);
  return v_req;
end;
$$;

create or replace function public.request_more_information(p_job_request_id uuid, p_message text)
returns public.job_requests
language plpgsql security definer
set search_path = ''
as $$
declare v_req public.job_requests;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if char_length(coalesce(trim(p_message), '')) < 5 then raise exception 'message_required' using errcode = 'P0001'; end if;
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found or v_req.status not in ('submitted', 'under_review', 'awaiting_information') then
    raise exception 'request_not_open' using errcode = 'P0001';
  end if;
  update public.job_requests set status = 'awaiting_information', reviewed_by = auth.uid() where id = v_req.id returning * into v_req;
  insert into public.job_request_updates (organisation_id, job_request_id, kind, body, created_by)
  values (v_req.organisation_id, v_req.id, 'info_request', trim(p_message), auth.uid());
  perform private.log_activity('job_request.info_requested', 'job_requests', v_req.id::text, v_req.organisation_id, null, '{}'::jsonb);
  perform private.notify_user(v_req.submitted_by, 'job_request.info_requested', 'client_request_info', v_req.organisation_id, null,
    jsonb_build_object('job_request_id', v_req.id, 'title', v_req.title),
    'request_info:' || v_req.id::text || ':' || (select count(*) from public.job_request_updates u
                                                   where u.job_request_id = v_req.id and u.kind = 'info_request')::text);
  return v_req;
end;
$$;

-- Client reply / addendum. Submitted requests are never edited silently:
-- further information is appended here, with a timestamp and author.
create or replace function public.add_job_request_reply(p_job_request_id uuid, p_message text)
returns public.job_requests
language plpgsql security definer
set search_path = ''
as $$
declare
  v_req public.job_requests;
  v_update uuid;
begin
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found or not private.is_org_member(v_req.organisation_id)
     or not (v_req.submitted_by = auth.uid() or private.is_org_manager(v_req.organisation_id)) then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;
  if v_req.status not in ('submitted', 'under_review', 'awaiting_information') then
    raise exception 'request_not_open' using errcode = 'P0001';
  end if;
  if char_length(coalesce(trim(p_message), '')) < 2 then raise exception 'message_required' using errcode = 'P0001'; end if;
  insert into public.job_request_updates (organisation_id, job_request_id, kind, body, created_by)
  values (v_req.organisation_id, v_req.id, 'client_reply', trim(p_message), auth.uid()) returning id into v_update;
  if v_req.status = 'awaiting_information' then
    update public.job_requests set status = 'submitted' where id = v_req.id returning * into v_req;
  end if;
  perform private.notify_admins('job_request.client_reply', 'admin_request_reply', v_req.organisation_id, null,
    jsonb_build_object('job_request_id', v_req.id, 'title', v_req.title), 'request_reply:' || v_update::text);
  return v_req;
end;
$$;

/**
 * Accept a request → exactly one project (row lock + unique source_job_request_id).
 * Repeating the action returns the same project. The original request, its
 * snapshot, attachments and mood board are preserved and linked.
 */
create or replace function public.accept_job_request(
  p_job_request_id uuid,
  p_title text default null,
  p_category_id uuid default null,
  p_priority public.project_priority default 'normal',
  p_agreed_completion_date date default null,
  p_assigned_admin_id uuid default null
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_req public.job_requests;
  v_project public.projects;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0002'; end if;
  if v_req.project_id is not null then
    return v_req.project_id;  -- idempotent
  end if;
  if v_req.status not in ('submitted', 'under_review', 'awaiting_information') then
    raise exception 'request_not_open' using errcode = 'P0001';
  end if;
  if p_assigned_admin_id is not null and not exists (
    select 1 from public.profiles where id = p_assigned_admin_id and is_admin and status = 'active') then
    raise exception 'assignee_not_admin' using errcode = 'P0001';
  end if;

  insert into public.projects (organisation_id, title, description, creative_brief, category_id, priority,
                               requested_completion_date, agreed_completion_date, assigned_admin_id, status,
                               created_by, source_job_request_id)
  values (v_req.organisation_id, coalesce(nullif(trim(p_title), ''), v_req.title), v_req.description,
          concat_ws(E'\n\n', nullif(trim(v_req.description), ''),
                    case when v_req.deliverables is not null then 'Deliverables: ' || v_req.deliverables end,
                    case when v_req.intended_use is not null then 'Intended use: ' || v_req.intended_use end,
                    case when v_req.additional_notes is not null then 'Additional information: ' || v_req.additional_notes end),
          coalesce(p_category_id, v_req.category_id), coalesce(p_priority, 'normal'),
          v_req.preferred_deadline, p_agreed_completion_date, coalesce(p_assigned_admin_id, auth.uid()), 'accepted',
          auth.uid(), v_req.id)
  returning * into v_project;

  update public.job_requests
     set status = 'accepted', project_id = v_project.id, reviewed_by = auth.uid(), decided_at = now()
   where id = v_req.id;
  update public.project_files set project_id = v_project.id where job_request_id = v_req.id and project_id is null;
  update public.project_moodboards set project_id = v_project.id where job_request_id = v_req.id;
  insert into public.job_request_updates (organisation_id, job_request_id, kind, body, metadata, created_by)
  values (v_req.organisation_id, v_req.id, 'decision', 'Accepted', jsonb_build_object('project_id', v_project.id), auth.uid());

  perform private.log_activity('project.created', 'projects', v_project.id::text, v_project.organisation_id, v_project.id,
    jsonb_build_object('title', v_project.title, 'from_request', v_req.id), true);
  perform private.log_activity('job_request.accepted', 'job_requests', v_req.id::text, v_req.organisation_id, v_project.id,
    jsonb_build_object('request_title', v_req.title), true);
  perform private.notify_user(v_req.submitted_by, 'job_request.accepted', 'client_request_accepted', v_req.organisation_id, v_project.id,
    jsonb_build_object('job_request_id', v_req.id, 'title', v_req.title, 'project_id', v_project.id,
                       'project_title', v_project.title, 'project_reference', v_project.reference),
    'request_accepted:' || v_req.id::text);
  perform private.notify_project_clients(v_project.id, 'project.created', 'client_project_created',
    jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'project_reference', v_project.reference),
    'project_created:' || v_project.id::text, v_req.submitted_by);
  return v_project.id;
end;
$$;

create or replace function public.decline_job_request(p_job_request_id uuid, p_note text default null)
returns public.job_requests
language plpgsql security definer
set search_path = ''
as $$
declare v_req public.job_requests;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found then raise exception 'request_not_found' using errcode = 'P0002'; end if;
  if v_req.status = 'declined' then return v_req; end if;
  if v_req.status not in ('submitted', 'under_review', 'awaiting_information') then
    raise exception 'request_not_open' using errcode = 'P0001';
  end if;
  update public.job_requests
     set status = 'declined', reviewed_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = v_req.id returning * into v_req;
  update public.project_moodboards set status = 'archived' where job_request_id = v_req.id;
  insert into public.job_request_updates (organisation_id, job_request_id, kind, body, created_by)
  values (v_req.organisation_id, v_req.id, 'decision', coalesce('Declined: ' || nullif(trim(p_note), ''), 'Declined'), auth.uid());
  perform private.log_activity('job_request.declined', 'job_requests', v_req.id::text, v_req.organisation_id, null, '{}'::jsonb);
  perform private.notify_user(v_req.submitted_by, 'job_request.declined', 'client_request_declined', v_req.organisation_id, null,
    jsonb_build_object('job_request_id', v_req.id, 'title', v_req.title, 'note', nullif(trim(p_note), '')),
    'request_declined:' || v_req.id::text);
  return v_req;
end;
$$;

-- Admin: mark a request as being reviewed (optional step).
create or replace function public.mark_job_request_under_review(p_job_request_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.job_requests set status = 'under_review', reviewed_by = auth.uid()
   where id = p_job_request_id and status = 'submitted';
end;
$$;

-- ---------------------------------------------------------------------------
-- Upload pipeline
-- ---------------------------------------------------------------------------
create or replace function private.safe_object_name(p_filename text)
returns text
language sql immutable
set search_path = ''
as $$
  select left(regexp_replace(regexp_replace(trim(p_filename), '[^A-Za-z0-9._-]+', '-', 'g'), '-{2,}', '-', 'g'), 150);
$$;

/**
 * The ONLY way to create file metadata. Validates: caller access to the
 * target, category allowed for the caller's role, file type, the LIVE bucket
 * size limit (so oversize files are refused before any bytes move), and builds
 * a collision-resistant key <org>/<uuid>/<safe-name>.
 */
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

  if not v_admin and p_category not in ('source', 'request_attachment', 'message_attachment', 'moodboard_image') then
    raise exception 'upload_category_not_allowed' using errcode = '42501';
  end if;
  if p_filename is null or p_filename ~ '[[:cntrl:]/\\]' or not private.allowed_upload_extension(p_filename) then
    raise exception 'upload_type_not_allowed' using errcode = 'P0001';
  end if;
  if p_category = 'moodboard_image' and lower(p_filename) !~ '\.(jpe?g|png|webp)$' then
    raise exception 'upload_type_not_allowed' using errcode = 'P0001', hint = 'Mood board images must be JPG, PNG or WEBP';
  end if;

  select file_size_limit into v_limit from storage.buckets where id = 'quarantine';
  v_limit := least(coalesce(v_limit, 104857600), 104857600);
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > v_limit then
    raise exception 'upload_too_large' using errcode = 'P0001', detail = v_limit::text;
  end if;

  -- Visibility: clients' uploads are shared with the project team; admins
  -- choose; working files are always internal.
  v_visible := case when p_category = 'working_file' then false when v_admin then coalesce(p_client_visible, true) else true end;
  v_path := v_org::text || '/' || v_id::text || '/' || private.safe_object_name(p_filename);

  insert into public.project_files (id, organisation_id, project_id, job_request_id, uploaded_by, category, bucket,
                                    object_path, original_filename, mime_type, size_bytes, client_visible)
  values (v_id, v_org, p_project_id, p_job_request_id, v_uid, p_category, 'quarantine',
          v_path, trim(p_filename), left(p_mime_type, 255), p_size_bytes, v_visible);

  return query select v_id, 'quarantine'::text, v_path, v_limit;
end;
$$;

create or replace function public.complete_upload(p_file_id uuid)
returns public.project_files
language plpgsql security definer
set search_path = ''
as $$
declare
  v_file public.project_files;
  v_size bigint;
begin
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found or v_file.uploaded_by <> auth.uid() or not private.session_ok() then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if v_file.status <> 'pending_upload' then return v_file; end if;  -- idempotent
  select (o.metadata ->> 'size')::bigint into v_size
    from storage.objects o where o.bucket_id = 'quarantine' and o.name = v_file.object_path;
  if v_size is null then raise exception 'upload_not_received' using errcode = 'P0001'; end if;
  update public.project_files set status = 'quarantined', size_bytes = v_size, upload_completed_at = now()
   where id = v_file.id returning * into v_file;
  return v_file;
end;
$$;

/**
 * Remove a file: the uploader before it is used (draft request / not yet
 * released), or an administrator at any time. Returns the storage location so
 * the server can delete the object. Mood board items using it are removed too.
 */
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
  update public.project_files set status = 'deleted', deleted_at = now() where id = v_file.id;
  delete from public.moodboard_items i using public.project_moodboards b
   where i.project_file_id = v_file.id and b.id = i.moodboard_id and b.status = 'draft';
  update public.moodboard_items set removed_at = now() where project_file_id = v_file.id and removed_at is null;
  perform private.log_activity('file.removed', 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
    jsonb_build_object('filename', v_file.original_filename));
  return query select v_file.bucket, v_file.object_path;
end;
$$;

create or replace function public.claim_files_for_scan(p_limit integer default 5)
returns setof public.project_files
language sql security definer
set search_path = ''
as $$
  update public.project_files f
     set scan_locked_at = now(), scan_attempts = f.scan_attempts + 1
   where f.id in (
     select id from public.project_files
      where status = 'quarantined' and (scan_locked_at is null or scan_locked_at < now() - interval '15 minutes')
      order by upload_completed_at
      limit greatest(1, least(p_limit, 20))
      for update skip locked)
  returning f.*;
$$;

/**
 * Scan outcome (service role worker):
 *   clean   → released (worker already copied it to project-files)
 *   infected→ rejected + admin alert       invalid → rejected (content ≠ type)
 *   error   → retry; rejected after 5 attempts
 */
create or replace function public.record_scan_result(
  p_file_id uuid, p_result text, p_sha256 text default null, p_size_bytes bigint default null, p_detail text default null
) returns public.project_files
language plpgsql security definer
set search_path = ''
as $$
declare
  v_file public.project_files;
  v_uploader_is_admin boolean;
  v_project_title text;
begin
  select * into v_file from public.project_files where id = p_file_id for update;
  if not found or v_file.status <> 'quarantined' then raise exception 'file_not_in_quarantine' using errcode = 'P0001'; end if;
  select is_admin into v_uploader_is_admin from public.profiles where id = v_file.uploaded_by;
  select title into v_project_title from public.projects where id = v_file.project_id;

  if p_result = 'clean' then
    update public.project_files
       set status = 'available', scan_status = 'clean', scanned_at = now(), released_at = now(), bucket = 'project-files',
           sha256 = p_sha256, size_bytes = coalesce(p_size_bytes, size_bytes), scan_locked_at = null, scan_error = null
     where id = v_file.id returning * into v_file;
    if v_file.project_id is not null and v_file.category not in ('moodboard_image') then
      perform private.log_activity('file.added', 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
        jsonb_build_object('filename', v_file.original_filename, 'category', v_file.category), v_file.client_visible);
    end if;
    if not v_uploader_is_admin and v_file.project_id is not null and v_file.category <> 'moodboard_image' then
      perform private.notify_admins('file.uploaded', 'admin_client_upload', v_file.organisation_id, v_file.project_id,
        jsonb_build_object('file_id', v_file.id, 'filename', v_file.original_filename, 'project_title', v_project_title,
                           'category', v_file.category), 'upload:' || v_file.id::text);
    elsif v_uploader_is_admin and v_file.client_visible and v_file.project_id is not null
          and v_file.category in ('client_document', 'deliverable') then
      perform private.notify_project_clients(v_file.project_id, 'file.shared', 'client_documents_available',
        jsonb_build_object('file_id', v_file.id, 'filename', v_file.original_filename, 'project_id', v_file.project_id,
                           'project_title', v_project_title), 'docs:' || v_file.id::text);
    end if;
  elsif p_result in ('infected', 'invalid') then
    update public.project_files
       set status = 'rejected', scan_status = case when p_result = 'infected' then 'infected'::public.scan_status else 'error'::public.scan_status end,
           scanned_at = now(), scan_locked_at = null, scan_error = left(p_detail, 1000)
     where id = v_file.id returning * into v_file;
    perform private.log_activity('file.' || p_result, 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
      jsonb_build_object('filename', v_file.original_filename, 'detail', left(p_detail, 200)));
    perform private.notify_admins('file.' || p_result, 'admin_upload_rejected', v_file.organisation_id, v_file.project_id,
      jsonb_build_object('file_id', v_file.id, 'filename', v_file.original_filename, 'project_title', v_project_title,
                         'reason', case when p_result = 'infected' then 'A virus or malware was detected'
                                        else 'The file content does not match its file type' end),
      'rejected:' || v_file.id::text);
  elsif p_result = 'error' then
    update public.project_files
       set scan_locked_at = null, scan_error = left(p_detail, 1000),
           status = case when scan_attempts >= 5 then 'rejected'::public.file_status else status end,
           scan_status = case when scan_attempts >= 5 then 'error'::public.scan_status else scan_status end
     where id = v_file.id returning * into v_file;
  else
    raise exception 'invalid_scan_result' using errcode = 'P0001';
  end if;
  return v_file;
end;
$$;

/** Worker (service role): abandon slots never completed; returns objects to delete. */
create or replace function public.cleanup_abandoned_uploads(p_older_than interval default interval '24 hours')
returns table (bucket text, object_path text)
language sql security definer
set search_path = ''
as $$
  update public.project_files
     set status = 'deleted', deleted_at = now(), scan_error = 'Upload abandoned'
   where status = 'pending_upload' and created_at < now() - p_older_than
  returning bucket, object_path;
$$;

/** Admin: share with / hide from the project team. Working files can never be shared. */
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

/** Audit a download. Re-checks the same rule as the download route. */
create or replace function public.record_file_download(p_file_id uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare v_file public.project_files;
begin
  select * into v_file from public.project_files where id = p_file_id;
  if not found or v_file.status <> 'available' or v_file.scan_status <> 'clean' then return false; end if;
  if not (private.is_admin()
          or (v_file.client_visible and (
                (v_file.project_id is not null and private.can_access_project(v_file.project_id))
             or (v_file.project_id is null and private.can_access_job_request(v_file.job_request_id))))) then
    return false;
  end if;
  perform private.log_activity('file.downloaded', 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
    jsonb_build_object('filename', v_file.original_filename));
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Discussion: admin alert when a client posts
-- ---------------------------------------------------------------------------
create or replace function private.on_project_message()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_is_admin boolean;
  v_title text;
begin
  select is_admin into v_is_admin from public.profiles where id = new.author_id;
  update public.projects set last_activity_at = new.created_at where id = new.project_id;
  if not coalesce(v_is_admin, false) then
    select title into v_title from public.projects where id = new.project_id;
    perform private.notify_admins('message.posted', 'admin_client_message', new.organisation_id, new.project_id,
      jsonb_build_object('message_id', new.id, 'project_title', v_title, 'project_id', new.project_id),
      'message:' || new.id::text);
  end if;
  return null;
end;
$$;
create trigger notify_admins after insert on public.project_messages
  for each row execute function private.on_project_message();

-- ---------------------------------------------------------------------------
-- Mood boards
-- ---------------------------------------------------------------------------
create or replace function private.moodboard_snapshot(p_board uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('title', b.title, 'description', b.description,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'type', i.item_type, 'file_id', i.project_file_id,
               'url', i.external_url, 'caption', i.caption, 'likes', i.likes_notes, 'dislikes', i.dislikes_notes,
               'sort_order', i.sort_order, 'removed_at', i.removed_at) order by i.sort_order, i.created_at)
             from public.moodboard_items i where i.moodboard_id = b.id), '[]'::jsonb),
    'captured_at', now())
  from public.project_moodboards b where b.id = p_board;
$$;

/** Accessible reordering: pass item ids in the new order. */
create or replace function public.reorder_moodboard_items(p_moodboard_id uuid, p_item_ids uuid[])
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.can_edit_moodboard(p_moodboard_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.moodboard_items i
     set sort_order = o.ord * 10
    from unnest(p_item_ids) with ordinality as o(id, ord)
   where i.id = o.id and i.moodboard_id = p_moodboard_id;
end;
$$;

/**
 * After submission: record what changed as a revision snapshot and alert the
 * administrator. Never changes project status or any approval.
 */
create or replace function public.submit_moodboard_changes(p_moodboard_id uuid, p_summary text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_board public.project_moodboards;
  v_rev uuid;
  v_since timestamptz;
  v_title text;
begin
  if not private.can_edit_moodboard(p_moodboard_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_board from public.project_moodboards where id = p_moodboard_id for update;
  if v_board.status <> 'submitted' then raise exception 'moodboard_not_submitted' using errcode = 'P0001'; end if;
  v_since := coalesce(v_board.last_revised_at, v_board.submitted_at);
  if not exists (select 1 from public.moodboard_items i
                  where i.moodboard_id = v_board.id
                    and (i.created_at > v_since or i.updated_at > v_since or i.removed_at > v_since))
     and v_board.updated_at <= v_since then
    raise exception 'moodboard_no_changes' using errcode = 'P0001';
  end if;
  insert into public.moodboard_revisions (organisation_id, moodboard_id, summary, snapshot, created_by)
  values (v_board.organisation_id, v_board.id, nullif(trim(p_summary), ''), private.moodboard_snapshot(v_board.id), auth.uid())
  returning id into v_rev;
  update public.project_moodboards set last_revised_at = now() where id = v_board.id;
  if v_board.job_request_id is not null then
    insert into public.job_request_updates (organisation_id, job_request_id, kind, body, metadata, created_by)
    values (v_board.organisation_id, v_board.job_request_id, 'moodboard_revision', nullif(trim(p_summary), ''),
            jsonb_build_object('revision_id', v_rev), auth.uid());
  end if;
  select coalesce(p.title, j.title) into v_title
    from public.project_moodboards b left join public.projects p on p.id = b.project_id
    left join public.job_requests j on j.id = b.job_request_id where b.id = v_board.id;
  perform private.log_activity('moodboard.revised', 'project_moodboards', v_board.id::text, v_board.organisation_id,
    v_board.project_id, jsonb_build_object('revision_id', v_rev, 'summary', nullif(trim(p_summary), '')), true);
  perform private.notify_admins('moodboard.revised', 'admin_moodboard_changed', v_board.organisation_id, v_board.project_id,
    jsonb_build_object('moodboard_id', v_board.id, 'title', v_title, 'project_id', v_board.project_id,
                       'job_request_id', v_board.job_request_id, 'summary', nullif(trim(p_summary), '')),
    'moodboard:' || v_rev::text);
  return v_rev;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
revoke execute on function
  public.claim_files_for_scan(integer), public.record_scan_result(uuid, text, text, bigint, text),
  public.cleanup_abandoned_uploads(interval)
  from authenticated;
grant execute on function
  public.claim_files_for_scan(integer), public.record_scan_result(uuid, text, text, bigint, text),
  public.cleanup_abandoned_uploads(interval)
  to service_role;
grant execute on function
  public.submit_job_request(uuid), public.request_more_information(uuid, text), public.add_job_request_reply(uuid, text),
  public.accept_job_request(uuid, text, uuid, public.project_priority, date, uuid), public.decline_job_request(uuid, text),
  public.mark_job_request_under_review(uuid),
  public.create_upload_slot(public.file_category, text, bigint, text, uuid, uuid, boolean), public.complete_upload(uuid),
  public.remove_file(uuid), public.set_file_visibility(uuid, boolean), public.record_file_download(uuid),
  public.reorder_moodboard_items(uuid, uuid[]), public.submit_moodboard_changes(uuid, text)
  to authenticated;
-- Stage 1 service-role-only functions stay service-role-only.
revoke execute on function public.mint_invitation_token(uuid, bytea), public.claim_notifications(text, integer),
  public.complete_notification(uuid, boolean, text, text, text), public.get_invitation_by_token(text),
  public.allowed_upload_extensions_check(text[]) from authenticated;
