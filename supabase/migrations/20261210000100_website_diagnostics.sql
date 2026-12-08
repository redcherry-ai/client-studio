-- Enhancement E3c (spec v1.5 §9) — website feedback with device and browser details.
--
-- * Each website feedback item can carry diagnostics: device type, browser,
--   operating system, viewport and optional steps to reproduce.
-- * Every value records where it came from:
--     studio  — captured from the Client Studio browser session that sent the feedback
--               (approximate; it may not be the device where the problem was seen)
--     client  — typed or corrected by the client
--     preview — captured from the website preview itself (reserved for a future
--               staging-site widget; nothing sets it yet)
-- * The client can correct the details later. Corrections are new rows that
--   supersede the previous ones; nothing is overwritten.
-- * Only these few fields are stored. No raw user-agent string, browsing
--   history, page contents or device identifiers.
-- * Stored page links have sensitive and tracking query parameters removed
--   (new items, and existing items once, below).

-- ---------------------------------------------------------------------------
-- Page links without tokens
-- ---------------------------------------------------------------------------
create or replace function private.clean_page_url(p_url text)
returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v_base text;
  v_query text;
  v_frag text;
  v_part text;
  v_key text;
  v_kept text[] := '{}';
begin
  if p_url is null then return null; end if;
  v_frag := substring(p_url from '#.*$');
  v_base := regexp_replace(p_url, '#.*$', '');
  v_query := substring(v_base from '\?(.*)$');
  v_base := regexp_replace(v_base, '\?.*$', '');
  if v_query is not null then
    foreach v_part in array string_to_array(v_query, '&') loop
      continue when v_part = '';
      v_key := lower(split_part(v_part, '=', 1));
      -- Credentials, one-time codes and personal details…
      continue when v_key ~ '(token|secret|passw|pwd|auth|session|sessid|signature|credential|otp|nonce|jwt|apikey|api_key|key$|^key|email|phone)'
                 or v_key in ('code', 'sig', 'sid', 'state', 'ticket', 'hash');
      -- …and tracking parameters.
      continue when v_key ~ '^(utm_|_ga|_gl$|fbclid|gclid|dclid|msclkid|mc_eid|mc_cid|igshid|yclid)';
      v_kept := v_kept || v_part;
    end loop;
  end if;
  return v_base
      || case when coalesce(array_length(v_kept, 1), 0) > 0 then '?' || array_to_string(v_kept, '&') else '' end
      || case when v_frag is not null and v_frag !~ '[=&]' then v_frag else '' end;   -- "#pricing" stays; "#access_token=…" goes
end;
$$;

alter table public.artwork_feedback_items disable trigger guard_write;   -- one-off clean-up of links already stored
update public.artwork_feedback_items set page_url = private.clean_page_url(page_url)
 where page_url is not null and page_url is distinct from private.clean_page_url(page_url);
alter table public.artwork_feedback_items enable trigger guard_write;
alter table public.artwork_feedback_items add constraint feedback_item_url_clean check (page_url is null or page_url = private.clean_page_url(page_url));

-- ---------------------------------------------------------------------------
-- Diagnostics
-- ---------------------------------------------------------------------------
create or replace function private.valid_diagnostic_sources(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'object'
     and not exists (select 1 from jsonb_each_text(p) e
                      where e.key not in ('device_type', 'browser', 'os', 'viewport')
                         or e.value not in ('studio', 'client', 'preview'));
$$;

create table public.feedback_item_diagnostics (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  feedback_item_id uuid not null,
  same_device      boolean,   -- the client says the problem was (true) / was not (false) seen on the device used to send feedback
  device_type      text check (device_type in ('desktop', 'laptop', 'tablet', 'phone', 'other')),
  browser          text check (char_length(browser) <= 100),
  os               text check (char_length(os) <= 100),
  viewport_width   integer check (viewport_width between 1 and 20000),
  viewport_height  integer check (viewport_height between 1 and 20000),
  steps            text check (char_length(steps) <= 4000),
  sources          jsonb not null default '{}'::jsonb check (private.valid_diagnostic_sources(sources)),
  recorded_by      uuid not null references public.profiles (id),
  supersedes_id    uuid references public.feedback_item_diagnostics (id),
  created_at       timestamptz not null default now(),
  foreign key (feedback_item_id, organisation_id) references public.artwork_feedback_items (id, organisation_id),
  check ((viewport_width is null) = (viewport_height is null))
);
create index feedback_item_diagnostics_item on public.feedback_item_diagnostics (feedback_item_id, created_at desc);
create trigger append_only before update or delete on public.feedback_item_diagnostics for each row execute function private.reject_mutation();
create trigger no_truncate before truncate on public.feedback_item_diagnostics for each statement execute function private.reject_mutation();

alter table public.feedback_item_diagnostics enable row level security;
alter table public.feedback_item_diagnostics force row level security;
grant all on public.feedback_item_diagnostics to service_role;
grant select on public.feedback_item_diagnostics to authenticated;   -- writes only through the functions below
create policy feedback_item_diagnostics_select on public.feedback_item_diagnostics for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.artwork_feedback_items i join public.artwork_feedback f on f.id = i.feedback_id
              where i.id = feedback_item_id and private.can_access_project(f.project_id)));

-- p_diag: {"device_type": "phone", "browser": "Safari 18", "os": "iOS 18", "viewport_width": 390, "viewport_height": 844,
--          "steps": "…", "same_device": true, "sources": {"device_type": "studio", …}}
-- Values that are blank are dropped (with their source). A value without a source is the client's own.
create or replace function private.record_item_diagnostics(p_item uuid, p_org uuid, p_diag jsonb, p_prev uuid)
returns public.feedback_item_diagnostics
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.feedback_item_diagnostics;
  v_sources jsonb := '{}'::jsonb;
  v_in jsonb := coalesce(p_diag -> 'sources', '{}'::jsonb);
  v_device text := nullif(btrim(coalesce(p_diag ->> 'device_type', '')), '');
  v_browser text := nullif(btrim(coalesce(p_diag ->> 'browser', '')), '');
  v_os text := nullif(btrim(coalesce(p_diag ->> 'os', '')), '');
  v_w integer;
  v_h integer;
  f text;
begin
  if jsonb_typeof(v_in) <> 'object' or not private.valid_diagnostic_sources(v_in) then raise exception 'invalid_diagnostics' using errcode = '22023'; end if;
  begin
    v_w := nullif(p_diag ->> 'viewport_width', '')::integer;
    v_h := nullif(p_diag ->> 'viewport_height', '')::integer;
  exception when others then raise exception 'invalid_diagnostics' using errcode = '22023';
  end;
  if (v_w is null) <> (v_h is null) or v_w not between 1 and 20000 or v_h not between 1 and 20000 then
    raise exception 'invalid_diagnostics' using errcode = '22023';
  end if;
  if v_device is not null and v_device not in ('desktop', 'laptop', 'tablet', 'phone', 'other') then raise exception 'invalid_diagnostics' using errcode = '22023'; end if;
  if char_length(v_browser) > 100 or char_length(v_os) > 100 or char_length(p_diag ->> 'steps') > 4000 then raise exception 'invalid_diagnostics' using errcode = '22023'; end if;
  foreach f in array array['device_type', 'browser', 'os', 'viewport'] loop
    if (f = 'device_type' and v_device is not null) or (f = 'browser' and v_browser is not null) or (f = 'os' and v_os is not null) or (f = 'viewport' and v_w is not null) then
      if coalesce(v_in ->> f, 'client') not in ('studio', 'client', 'preview') then raise exception 'invalid_diagnostics' using errcode = '22023'; end if;
      v_sources := v_sources || jsonb_build_object(f, coalesce(v_in ->> f, 'client'));
    end if;
  end loop;
  if v_device is null and v_browser is null and v_os is null and v_w is null and nullif(btrim(coalesce(p_diag ->> 'steps', '')), '') is null
     and p_diag ->> 'same_device' is null and p_prev is null then
    return null;   -- nothing to record
  end if;
  insert into public.feedback_item_diagnostics (organisation_id, feedback_item_id, same_device, device_type, browser, os, viewport_width, viewport_height,
                                               steps, sources, recorded_by, supersedes_id)
  values (p_org, p_item, (p_diag ->> 'same_device')::boolean, v_device, v_browser, v_os, v_w, v_h,
          nullif(btrim(coalesce(p_diag ->> 'steps', '')), ''), v_sources, auth.uid(), p_prev)
  returning * into v_row;
  return v_row;
end;
$$;
revoke execute on function private.record_item_diagnostics(uuid, uuid, jsonb, uuid) from public, anon, authenticated;

-- The client corrects or adds to the details. A changed value is labelled "supplied by the client";
-- an unchanged value keeps its original source. Red Cherry is told.
create or replace function public.correct_feedback_diagnostics(p_item_id uuid, p_diagnostics jsonb)
returns public.feedback_item_diagnostics
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.artwork_feedback_items;
  v_fb public.artwork_feedback;
  v_project public.projects;
  v_pkg public.proof_packages;
  v_prev public.feedback_item_diagnostics;
  v_row public.feedback_item_diagnostics;
  v_sources jsonb := '{}'::jsonb;
  v_prev_values jsonb;
  v_new_values jsonb;
  f text;
begin
  if v_uid is null or not private.session_ok() or private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_diagnostics is null or jsonb_typeof(p_diagnostics) <> 'object' then raise exception 'invalid_diagnostics' using errcode = '22023'; end if;
  select * into v_item from public.artwork_feedback_items where id = p_item_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_fb from public.artwork_feedback where id = v_item.feedback_id;
  if not private.can_access_project(v_fb.project_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- The author, or a client manager of the organisation.
  if v_fb.author_id <> v_uid and not exists (select 1 from public.organisation_memberships m
        where m.organisation_id = v_fb.organisation_id and m.user_id = v_uid and m.status = 'active' and m.role = 'client_manager') then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = v_fb.project_id;
  if v_project.status in ('archived', 'declined') then raise exception 'project_closed' using errcode = 'P0001'; end if;
  -- One correction at a time per item.
  perform 1 from public.artwork_feedback_items where id = v_item.id for update;
  select * into v_prev from public.feedback_item_diagnostics where feedback_item_id = v_item.id order by created_at desc, id limit 1;

  v_prev_values := jsonb_build_object('device_type', v_prev.device_type, 'browser', v_prev.browser, 'os', v_prev.os,
                                      'viewport', case when v_prev.viewport_width is not null then v_prev.viewport_width || 'x' || v_prev.viewport_height end);
  v_new_values := jsonb_build_object('device_type', nullif(btrim(coalesce(p_diagnostics ->> 'device_type', '')), ''), 'browser', nullif(btrim(coalesce(p_diagnostics ->> 'browser', '')), ''),
                                     'os', nullif(btrim(coalesce(p_diagnostics ->> 'os', '')), ''),
                                     'viewport', case when nullif(p_diagnostics ->> 'viewport_width', '') is not null then (p_diagnostics ->> 'viewport_width') || 'x' || (p_diagnostics ->> 'viewport_height') end);
  foreach f in array array['device_type', 'browser', 'os', 'viewport'] loop
    -- The browser cannot vouch for a value it did not capture: only an unchanged value keeps its earlier source.
    v_sources := v_sources || jsonb_build_object(f, case when v_prev.id is not null and v_new_values ->> f is not distinct from v_prev_values ->> f
                                                           then coalesce(v_prev.sources ->> f, 'client') else 'client' end);
  end loop;
  v_row := private.record_item_diagnostics(v_item.id, v_fb.organisation_id, (p_diagnostics - 'sources') || jsonb_build_object('sources', v_sources), coalesce(v_prev.id, null));
  if v_row.id is null then
    -- First details for an item that had none, with nothing in them: refuse quietly.
    raise exception 'diagnostics_empty' using errcode = '22023';
  end if;

  select p.* into v_pkg from public.proof_packages p join public.artwork_versions v on v.proof_package_id = p.id where v.id = v_fb.artwork_version_id;
  perform private.log_activity('feedback.diagnostics_corrected', 'feedback_item_diagnostics', v_row.id::text, v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('feedback_id', v_fb.id, 'feedback_item_id', v_item.id, 'package_title', v_pkg.title), true);
  perform private.notify_admins('feedback.diagnostics_corrected', 'admin_diagnostics_corrected', v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id, 'package_title', v_pkg.title,
      'author_name', (select coalesce(full_name, email) from public.profiles where id = v_uid)),
    'diagnostics:' || v_row.id::text);
  return v_row;
end;
$$;
revoke execute on function public.correct_feedback_diagnostics(uuid, jsonb) from public, anon;
grant execute on function public.correct_feedback_diagnostics(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Feedback submission: clean links, record diagnostics (previous definition plus these additions)
-- ---------------------------------------------------------------------------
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
    v_url := private.clean_page_url(v_url);   -- E3c: no tokens or tracking parameters in stored links
    insert into public.artwork_feedback_items (organisation_id, feedback_id, website_page_id, page_url, is_general, description, sort_order)
    values (v_fb.organisation_id, v_fb.id, v_page, v_url, v_general and v_page is null and v_url is null, left(btrim(v_item ->> 'description'), 10000), v_idx)
    returning id into v_item_id;
    -- E3c: optional device / browser details for this item, each value labelled with where it came from.
    if jsonb_typeof(v_item -> 'diagnostics') = 'object' then
      perform private.record_item_diagnostics(v_item_id, v_fb.organisation_id, v_item -> 'diagnostics', null);
    elsif v_item ? 'diagnostics' and jsonb_typeof(v_item -> 'diagnostics') <> 'null' then
      raise exception 'invalid_diagnostics' using errcode = '22023';
    end if;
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
