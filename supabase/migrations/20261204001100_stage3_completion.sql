-- Stage 3 — Milestone 7: completeness fixes found when checking the brief item by item.
--  * Proof-ready emails carry Red Cherry's short message (brief §14).
--  * Changes-requested emails say whether annotated files are attached (§14).
--  * Approval emails carry the approval type, time, organisation and approver (§14).
--  * An internal Red Cherry approval now notifies the administrators (§19).
-- The functions below are the previous definitions with only those payload changes.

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
    'version_number', v_number, 'requested_review_date', v_ver.requested_review_date,
    'message', left(v_ver.notes, 300));
  perform private.log_activity('proof.published', 'artwork_versions', v_ver.id::text, v_pkg.organisation_id, v_project.id,
    v_payload - 'project_title' - 'project_reference' - 'message', true);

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
  v_item_ids uuid[] := '{}'::uuid[];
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
                       'items', coalesce(array_length(v_item_ids, 1), 0), 'files', jsonb_array_length(coalesce(p_files, '[]'::jsonb)),
                       'annotated_files', (select count(*) from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) x where x ->> 'kind' = 'annotated_pdf')),
    'feedback:' || v_fb.id::text);
  return v_fb;
end;
$$;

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
    'version_number', p_ver.version_number, 'completes', v_completes, 'approved_at', p_appr.approved_at,
    'organisation_name', (select name from public.organisations where id = p_appr.organisation_id),
    'approver_name', (select coalesce(full_name, email) from public.profiles where id = coalesce(p_appr.approver_id, p_appr.recorded_by)));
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
      v_payload, 'approval:' || p_appr.id::text);
  elsif p_appr.approval_type = 'internal' then
    -- Brief §19: an internal approval is recorded AND generates an internal notification.
    perform private.notify_admins('artwork.internal_approval', 'admin_internal_approval', p_appr.organisation_id, p_appr.project_id,
      v_payload, 'internal-approval:' || p_appr.id::text);
  end if;
  if v_completes then
    perform private.notify_project_clients(p_project.id, 'artwork.approved', 'client_approval_confirmed',
      v_payload || jsonb_build_object('recorded', p_appr.approval_type = 'client_recorded', 'internal', p_appr.approval_type = 'internal'),
      'approved:' || p_appr.id::text);
  end if;
end;
$$;
