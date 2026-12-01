-- Stage 3 — Milestone 3: client review and feedback.
--
-- submit_artwork_feedback() is the only way to create feedback. It is linked
-- to the exact version reviewed, idempotent, and refused once a version is
-- superseded or approved. Change requests move the version and package to
-- "changes requested"; comments do not change any status. Red Cherry is
-- told immediately (durable outbox). Attachments (annotated PDFs, supporting
-- files, website screenshots) are the author's own 'feedback' uploads; they
-- stay in private storage and are visible only to Red Cherry and people with
-- access to the project.

-- Feedback uploads are announced by the feedback email, not by a separate
-- "client upload" email when the scan finishes.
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
    if not v_uploader_is_admin and v_file.project_id is not null and v_file.category not in ('moodboard_image', 'feedback') then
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

-- Feedback may consist of items and/or files only; submit_artwork_feedback()
-- requires at least one of text, items or files (the legacy one-attachment
-- check no longer fits).
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.artwork_feedback'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%attachment_file_id IS NOT NULL%';
  if c is not null then execute format('alter table public.artwork_feedback drop constraint %I', c); end if;
end $$;

create or replace function public.submit_artwork_feedback(
  p_version_id uuid,
  p_kind public.feedback_kind,
  p_body text,
  p_items jsonb default '[]'::jsonb,
  p_files jsonb default '[]'::jsonb,
  p_idempotency_key uuid default null
) returns public.artwork_feedback
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ver public.artwork_versions;
  v_pkg public.proof_packages;
  v_project public.projects;
  v_fb public.artwork_feedback;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_item jsonb;
  v_file jsonb;
  v_item_ids uuid[] := '{}';
  v_item_id uuid;
  v_idx integer := 0;
  v_pf public.project_files;
  v_page uuid;
  v_url text;
  v_general boolean;
  v_item_index integer;
begin
  if v_uid is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'idempotency_key_required' using errcode = '22023'; end if;
  select * into v_fb from public.artwork_feedback where idempotency_key = p_idempotency_key;
  if found then
    if v_fb.author_id <> v_uid then raise exception 'idempotency_key_reused' using errcode = '22023'; end if;
    return v_fb;
  end if;

  select * into v_ver from public.artwork_versions where id = p_version_id;
  if not found or private.is_admin() or not private.can_access_project(v_ver.project_id) or v_ver.status = 'draft' then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  -- Serialise with publishing and approval of this package.
  select * into v_pkg from public.proof_packages where id = v_ver.proof_package_id for update;
  -- A simultaneous retry may have finished while we waited for the lock.
  select * into v_fb from public.artwork_feedback where idempotency_key = p_idempotency_key;
  if found then
    if v_fb.author_id <> v_uid then raise exception 'idempotency_key_reused' using errcode = '22023'; end if;
    return v_fb;
  end if;
  select * into v_ver from public.artwork_versions where id = p_version_id;
  if v_ver.status <> 'published' then raise exception 'version_superseded' using errcode = 'P0001'; end if;
  if v_ver.review_status = 'approved' or v_pkg.status in ('approved', 'archived') then raise exception 'version_approved' using errcode = 'P0001'; end if;
  select * into v_project from public.projects where id = v_ver.project_id;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_typeof(coalesce(p_files, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 50 or jsonb_array_length(coalesce(p_files, '[]'::jsonb)) > 30 then
    raise exception 'invalid_feedback' using errcode = '22023';
  end if;
  if v_pkg.proof_type <> 'website_preview' and jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 0 then
    raise exception 'items_are_for_websites' using errcode = '22023';
  end if;
  if v_body is null and jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then
    raise exception 'feedback_empty' using errcode = '22023';
  end if;
  if char_length(v_body) > 20000 then raise exception 'feedback_too_long' using errcode = '22023'; end if;

  insert into public.artwork_feedback (organisation_id, project_id, artwork_version_id, author_id, kind, body, idempotency_key)
  values (v_ver.organisation_id, v_ver.project_id, v_ver.id, v_uid, p_kind, v_body, p_idempotency_key)
  returning * into v_fb;

  -- Items (website previews): one page from the list, one URL on the staging site, or the site in general.
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_idx := v_idx + 1;
    v_page := nullif(v_item ->> 'page_id', '')::uuid;
    v_url := nullif(btrim(coalesce(v_item ->> 'page_url', '')), '');
    v_general := coalesce((v_item ->> 'general')::boolean, false);
    if coalesce(btrim(v_item ->> 'description'), '') = '' then raise exception 'item_description_required' using errcode = '22023'; end if;
    if v_page is not null and not exists (select 1 from public.website_pages where id = v_page and proof_package_id = v_pkg.id and archived_at is null) then
      raise exception 'invalid_page' using errcode = '22023';
    end if;
    if v_url is not null and (not private.is_safe_preview_url(v_url)
        or (v_pkg.staging_origin is not null and private.url_origin(v_url) <> v_pkg.staging_origin)) then
      raise exception 'invalid_page_url' using errcode = '22023';
    end if;
    insert into public.artwork_feedback_items (organisation_id, feedback_id, website_page_id, page_url, is_general, description, sort_order)
    values (v_fb.organisation_id, v_fb.id, v_page, v_url, v_general and v_page is null and v_url is null, left(btrim(v_item ->> 'description'), 10000), v_idx)
    returning id into v_item_id;
    v_item_ids := v_item_ids || v_item_id;
  end loop;

  -- Attachments: the author's own feedback uploads on this project, not used elsewhere.
  for v_file in select * from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) loop
    select * into v_pf from public.project_files where id = nullif(v_file ->> 'file_id', '')::uuid for update;
    if not found or v_pf.uploaded_by <> v_uid or v_pf.project_id is distinct from v_ver.project_id or v_pf.category <> 'feedback'
       or v_pf.status in ('rejected', 'deleted', 'pending_upload')
       or exists (select 1 from public.artwork_feedback_files where file_id = v_pf.id) then
      raise exception 'invalid_feedback_file' using errcode = '42501';
    end if;
    if (v_file ->> 'kind') = 'annotated_pdf' and lower(v_pf.original_filename) not like '%.pdf' then
      raise exception 'annotated_pdf_must_be_pdf' using errcode = '22023';
    end if;
    v_item_index := nullif(v_file ->> 'item_index', '')::integer;
    if v_item_index is not null and (v_item_index < 1 or v_item_index > coalesce(array_length(v_item_ids, 1), 0)) then
      raise exception 'invalid_feedback' using errcode = '22023';
    end if;
    insert into public.artwork_feedback_files (feedback_id, organisation_id, file_id, kind, feedback_item_id)
    values (v_fb.id, v_fb.organisation_id, v_pf.id,
            case when (v_file ->> 'kind') = 'annotated_pdf' then 'annotated_pdf'::public.feedback_file_kind else 'supporting'::public.feedback_file_kind end,
            case when v_item_index is not null then v_item_ids[v_item_index] end);
    update public.project_files set client_visible = true where id = v_pf.id;
  end loop;

  if p_kind = 'change_request' then
    update public.artwork_versions set review_status = 'changes_requested' where id = v_ver.id;
    update public.proof_packages set status = 'changes_requested' where id = v_pkg.id;
  end if;

  perform private.log_activity('feedback.submitted', 'artwork_feedback', v_fb.id::text, v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('kind', p_kind, 'package_title', v_pkg.title, 'proof_package_id', v_pkg.id, 'version_number', v_ver.version_number,
                       'items', coalesce(array_length(v_item_ids, 1), 0), 'files', jsonb_array_length(coalesce(p_files, '[]'::jsonb))), true);
  perform private.notify_admins('feedback.submitted',
    case when p_kind = 'change_request' then 'admin_changes_requested' else 'admin_feedback_comment' end,
    v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id,
                       'package_title', v_pkg.title, 'proof_type', v_pkg.proof_type, 'version_number', v_ver.version_number,
                       'organisation_name', (select name from public.organisations where id = v_fb.organisation_id),
                       'author_name', (select coalesce(full_name, email) from public.profiles where id = v_uid),
                       'items', coalesce(array_length(v_item_ids, 1), 0), 'files', jsonb_array_length(coalesce(p_files, '[]'::jsonb))),
    'feedback:' || v_fb.id::text);
  return v_fb;
end;
$$;

-- A later clarification on one's own feedback (the original is never edited).
create or replace function public.add_feedback_amendment(p_feedback_id uuid, p_body text)
returns public.artwork_feedback_amendments
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fb public.artwork_feedback;
  v_am public.artwork_feedback_amendments;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
begin
  select * into v_fb from public.artwork_feedback where id = p_feedback_id;
  if not found or v_fb.author_id <> auth.uid() or not private.session_ok() or not private.can_access_project(v_fb.project_id) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if v_fb.status in ('resolved', 'superseded') then raise exception 'feedback_closed' using errcode = 'P0001'; end if;
  if v_body is null or char_length(v_body) > 20000 then raise exception 'invalid_feedback' using errcode = '22023'; end if;
  insert into public.artwork_feedback_amendments (organisation_id, feedback_id, body, created_by)
  values (v_fb.organisation_id, v_fb.id, v_body, auth.uid()) returning * into v_am;
  perform private.log_activity('feedback.amended', 'artwork_feedback', v_fb.id::text, v_fb.organisation_id, v_fb.project_id, '{}'::jsonb, true);
  perform private.notify_admins('feedback.amended', 'admin_feedback_comment', v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('project_id', v_fb.project_id, 'project_title', (select title from public.projects where id = v_fb.project_id),
                       'proof_package_id', v_fb.proof_package_id, 'package_title', (select title from public.proof_packages where id = v_fb.proof_package_id),
                       'amendment', true), 'amendment:' || v_am.id::text);
  return v_am;
end;
$$;

revoke execute on function public.submit_artwork_feedback(uuid, public.feedback_kind, text, jsonb, jsonb, uuid),
                         public.add_feedback_amendment(uuid, text) from public, anon;
grant execute on function public.submit_artwork_feedback(uuid, public.feedback_kind, text, jsonb, jsonb, uuid),
                        public.add_feedback_amendment(uuid, text) to authenticated;
