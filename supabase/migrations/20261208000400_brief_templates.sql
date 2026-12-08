-- Enhancement E2b (spec v1.5 §5) — custom creative briefing templates.
--
-- Request ESSENTIALS stay fixed columns (title, category, deliverables, use,
-- deadline, briefing method, written description, mood board): submission,
-- project creation and dashboards rely on them. Everything else is a template
-- question that Red Cherry edits without code changes. Decision F3: the
-- former fixed "creative direction" questions are now the editable
-- "General design brief" template (fallback for categories without their own).
--
-- * Templates are edited as a working copy (brief_template_fields); PUBLISHING
--   freezes the questions into an immutable brief_template_versions row.
-- * A draft request pins the version it was started on; republishing never
--   changes a draft's questions or loses its answers. Submission snapshots the
--   exact questions and answers.
-- * Required questions are checked server-side. A question marked
--   "optional for visual briefs" is not required when the client chooses a
--   mood board only; factual questions stay required.

create type public.brief_field_type as enum (
  'short_text', 'long_text', 'number', 'date', 'dropdown', 'multiple_choice', 'checkbox', 'url', 'file_upload', 'colour', 'heading', 'explanation');
create type public.brief_template_status as enum ('draft', 'published', 'archived');

create table public.brief_templates (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 2 and 120),
  description        text check (char_length(description) <= 1000),
  status             public.brief_template_status not null default 'draft',
  is_fallback        boolean not null default false,
  current_version_id uuid,
  created_by         uuid default auth.uid() references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index brief_templates_one_fallback on public.brief_templates (is_fallback) where is_fallback;
create trigger touch before update on public.brief_templates for each row execute function private.touch_updated_at();
create trigger audit after insert or update on public.brief_templates for each row execute function private.audit_row();

create table public.brief_template_fields (
  id              uuid primary key default gen_random_uuid(),
  template_id     uuid not null references public.brief_templates (id) on delete cascade,
  key             text not null check (key ~ '^[a-z][a-z0-9_]{0,49}$'),
  type            public.brief_field_type not null,
  label           text not null check (char_length(label) between 1 and 300),
  help_text       text check (char_length(help_text) <= 1000),
  required        boolean not null default false,
  visual_optional boolean not null default false,
  options         jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 50),
  sort_order      integer not null default 0,
  unique (template_id, key)
);
-- Any change to the working copy marks the template as changed since publishing.
create or replace function private.touch_template() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.brief_templates set updated_at = now() where id = coalesce(new.template_id, old.template_id);
  return null;
end; $$;
create trigger touch_template after insert or update or delete on public.brief_template_fields for each row execute function private.touch_template();

create table public.brief_template_versions (
  id             uuid primary key default gen_random_uuid(),
  template_id    uuid not null references public.brief_templates (id),
  version_number integer not null check (version_number > 0),
  name           text not null,
  fields         jsonb not null check (jsonb_typeof(fields) = 'array'),
  published_by   uuid references public.profiles (id),
  published_at   timestamptz not null default now(),
  unique (template_id, version_number)
);
create trigger append_only before update or delete on public.brief_template_versions for each row execute function private.reject_mutation();
alter table public.brief_templates add constraint brief_templates_current_fk foreign key (current_version_id) references public.brief_template_versions (id);

create table public.brief_template_categories (
  template_id uuid not null references public.brief_templates (id) on delete cascade,
  category_id uuid not null references public.project_categories (id) on delete cascade,
  primary key (template_id, category_id)
);
create trigger audit after insert or delete on public.brief_template_categories for each row execute function private.audit_row();

alter table public.job_requests add column brief_template_version_id uuid references public.brief_template_versions (id);

create table public.job_request_brief_responses (
  job_request_id      uuid primary key references public.job_requests (id),
  organisation_id     uuid not null references public.organisations (id),
  template_version_id uuid references public.brief_template_versions (id),
  answers             jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  updated_by          uuid default auth.uid() references public.profiles (id),
  updated_at          timestamptz not null default now()
);
create trigger audit after insert or update on public.job_request_brief_responses for each row execute function private.audit_row();

-- ---------------------------------------------------------------------------
-- RLS: published templates are readable by signed-in users; drafts and the
-- working copy are Red Cherry-only; answers follow request access.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['brief_templates', 'brief_template_fields', 'brief_template_versions', 'brief_template_categories', 'job_request_brief_responses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy brief_templates_select on public.brief_templates for select to authenticated
  using ((select private.is_admin()) or (status = 'published' and (select private.session_ok())));
grant insert (name, description), update (name, description) on public.brief_templates to authenticated;
create policy brief_templates_admin_insert on public.brief_templates for insert to authenticated with check ((select private.is_admin()));
create policy brief_templates_admin_update on public.brief_templates for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create policy brief_fields_admin on public.brief_template_fields for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
grant insert, update, delete on public.brief_template_fields to authenticated;

create policy brief_versions_select on public.brief_template_versions for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.brief_templates t where t.current_version_id = brief_template_versions.id and t.status = 'published')
  or exists (select 1 from public.job_requests r where r.brief_template_version_id = brief_template_versions.id and private.can_access_job_request(r.id)));

create policy brief_categories_select on public.brief_template_categories for select to authenticated using (true);
create policy brief_categories_admin_insert on public.brief_template_categories for insert to authenticated with check ((select private.is_admin()));
create policy brief_categories_admin_delete on public.brief_template_categories for delete to authenticated using ((select private.is_admin()));
grant insert, delete on public.brief_template_categories to authenticated;

create policy brief_responses_select on public.job_request_brief_responses for select to authenticated using (private.can_access_job_request(job_request_id));

-- ---------------------------------------------------------------------------
-- Publishing, duplicating
-- ---------------------------------------------------------------------------
create or replace function private.publish_template(p_template_id uuid)
returns public.brief_templates
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t public.brief_templates;
  v_fields jsonb;
  v_version uuid;
  f record;
begin
  select * into v_t from public.brief_templates where id = p_template_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.brief_template_fields where template_id = v_t.id and type not in ('heading', 'explanation')) then
    raise exception 'template_has_no_questions' using errcode = 'P0001';
  end if;
  for f in select * from public.brief_template_fields where template_id = v_t.id loop
    if f.type in ('dropdown', 'multiple_choice') and jsonb_array_length(f.options) < 2 then
      raise exception 'template_field_needs_options' using errcode = 'P0001', detail = f.label;
    end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'type', type, 'label', label, 'help_text', help_text, 'required', required,
                                                'visual_optional', visual_optional, 'options', options) order by sort_order, key), '[]'::jsonb)
    into v_fields from public.brief_template_fields where template_id = v_t.id;
  insert into public.brief_template_versions (template_id, version_number, name, fields, published_by)
  values (v_t.id, (select coalesce(max(version_number), 0) + 1 from public.brief_template_versions where template_id = v_t.id), v_t.name, v_fields, auth.uid())
  returning id into v_version;
  update public.brief_templates set status = 'published', current_version_id = v_version where id = v_t.id returning * into v_t;
  perform private.log_activity('brief_template.published', 'brief_templates', v_t.id::text, null, null,
    jsonb_build_object('name', v_t.name, 'version_id', v_version));
  return v_t;
end;
$$;
revoke execute on function private.publish_template(uuid) from public, anon, authenticated;

create or replace function public.publish_brief_template(p_template_id uuid)
returns public.brief_templates
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  return private.publish_template(p_template_id);
end;
$$;

create or replace function public.duplicate_brief_template(p_template_id uuid, p_name text)
returns public.brief_templates
language plpgsql security definer
set search_path = ''
as $$
declare v_t public.brief_templates;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  insert into public.brief_templates (name, description)
  select left(btrim(p_name), 120), description from public.brief_templates where id = p_template_id
  returning * into v_t;
  if v_t.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.brief_template_fields (template_id, key, type, label, help_text, required, visual_optional, options, sort_order)
  select v_t.id, key, type, label, help_text, required, visual_optional, options, sort_order from public.brief_template_fields where template_id = p_template_id;
  return v_t;
end;
$$;

-- ---------------------------------------------------------------------------
-- Which template applies to a request
-- ---------------------------------------------------------------------------
create or replace function private.default_template_version(p_category uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  -- The category's only published template; otherwise the fallback (General).
  select coalesce(
    (select max(t.current_version_id::text)::uuid from public.brief_templates t join public.brief_template_categories c on c.template_id = t.id
      where c.category_id = p_category and t.status = 'published'
     having count(*) = 1),
    (select t.current_version_id from public.brief_templates t where t.is_fallback and t.status = 'published'));
$$;

create or replace function private.can_edit_request_brief(p_req public.job_requests)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin()
      or (p_req.status = 'draft' and private.is_org_member(p_req.organisation_id)
          and (p_req.submitted_by = auth.uid() or private.is_org_manager(p_req.organisation_id)));
$$;

-- Choose (or change) the template for a draft. Answers are kept by question key.
create or replace function public.set_request_brief_template(p_job_request_id uuid, p_template_id uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_req public.job_requests;
  v_t public.brief_templates;
begin
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found or v_req.status <> 'draft' or not private.can_edit_request_brief(v_req) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_t from public.brief_templates where id = p_template_id;
  if not found or v_t.status <> 'published' or not (v_t.is_fallback or exists (
      select 1 from public.brief_template_categories c where c.template_id = v_t.id and c.category_id = v_req.category_id)) then
    raise exception 'template_not_available' using errcode = 'P0001';
  end if;
  update public.job_requests set brief_template_version_id = v_t.current_version_id where id = v_req.id;
  insert into public.job_request_brief_responses (job_request_id, organisation_id, template_version_id)
  values (v_req.id, v_req.organisation_id, v_t.current_version_id)
  on conflict (job_request_id) do update set template_version_id = excluded.template_version_id, updated_at = now(), updated_by = auth.uid();
  return v_t.current_version_id;
end;
$$;

-- Validates one answer against its question. Returns the cleaned value (or null to drop it).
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
                              and f.category = 'request_attachment' and f.status not in ('deleted', 'rejected'))) then
      raise exception 'invalid_brief_answer' using errcode = '22023', detail = p_field ->> 'label';
    end if;
    return case when jsonb_array_length(p_value) = 0 then null else p_value end;
  end if;
  return null;
end;
$$;

create or replace function public.save_brief_answers(p_job_request_id uuid, p_answers jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_req public.job_requests;
  v_version uuid;
  v_fields jsonb;
  v_existing jsonb;
  v_clean jsonb := '{}'::jsonb;
  f jsonb;
  v_val jsonb;
begin
  select * into v_req from public.job_requests where id = p_job_request_id for update;
  if not found or v_req.status <> 'draft' or not private.can_edit_request_brief(v_req) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'invalid_brief_answer' using errcode = '22023'; end if;
  v_version := coalesce(v_req.brief_template_version_id, private.default_template_version(v_req.category_id));
  if v_version is null then raise exception 'template_not_available' using errcode = 'P0001'; end if;
  select fields into v_fields from public.brief_template_versions where id = v_version;
  select answers into v_existing from public.job_request_brief_responses where job_request_id = v_req.id;
  -- Keep answers to questions not on this template (e.g. after switching template), so nothing typed is lost.
  v_clean := coalesce(v_existing, '{}'::jsonb) - (select coalesce(array_agg(x ->> 'key'), '{}') from jsonb_array_elements(v_fields) x);
  for f in select * from jsonb_array_elements(v_fields) loop
    v_val := private.clean_brief_answer(f, coalesce(p_answers, '{}'::jsonb) -> (f ->> 'key'), v_req.id);
    if v_val is not null then v_clean := v_clean || jsonb_build_object(f ->> 'key', v_val); end if;
  end loop;
  update public.job_requests set brief_template_version_id = v_version where id = v_req.id and brief_template_version_id is distinct from v_version;
  insert into public.job_request_brief_responses (job_request_id, organisation_id, template_version_id, answers)
  values (v_req.id, v_req.organisation_id, v_version, v_clean)
  on conflict (job_request_id) do update set answers = excluded.answers, template_version_id = excluded.template_version_id,
                                             updated_at = now(), updated_by = auth.uid();
  return v_clean;
end;
$$;

-- Required questions still unanswered (labels), honouring "optional for visual briefs".
create or replace function private.brief_missing(p_job_request_id uuid)
returns text[]
language sql stable security definer
set search_path = ''
as $$
  select coalesce(array_agg(f ->> 'label' order by ord), '{}')
    from public.job_requests r
    join public.brief_template_versions v on v.id = coalesce(r.brief_template_version_id, private.default_template_version(r.category_id))
    cross join lateral jsonb_array_elements(v.fields) with ordinality as x(f, ord)
    left join public.job_request_brief_responses a on a.job_request_id = r.id
   where r.id = p_job_request_id
     and (f ->> 'required')::boolean
     and f ->> 'type' not in ('heading', 'explanation')
     and not ((f ->> 'visual_optional')::boolean and r.briefing_method = 'moodboard')
     and (a.answers -> (f ->> 'key') is null or a.answers -> (f ->> 'key') = 'false'::jsonb);
$$;

create or replace function public.get_brief_missing(p_job_request_id uuid)
returns text[]
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.can_access_job_request(p_job_request_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return private.brief_missing(p_job_request_id);
end;
$$;

revoke execute on function private.default_template_version(uuid), private.can_edit_request_brief(public.job_requests),
  private.clean_brief_answer(jsonb, jsonb, uuid), private.brief_missing(uuid) from public, anon, authenticated;
revoke execute on function public.publish_brief_template(uuid), public.duplicate_brief_template(uuid, text),
  public.set_request_brief_template(uuid, uuid), public.save_brief_answers(uuid, jsonb), public.get_brief_missing(uuid) from public, anon;
grant execute on function public.publish_brief_template(uuid), public.duplicate_brief_template(uuid, text),
  public.set_request_brief_template(uuid, uuid), public.save_brief_answers(uuid, jsonb), public.get_brief_missing(uuid) to authenticated;


-- ---------------------------------------------------------------------------
-- Starter templates (editable). Published as version 1.
-- ---------------------------------------------------------------------------
create or replace function private.seed_brief_template(p_name text, p_description text, p_categories text[], p_fallback boolean, p_fields jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.brief_templates (name, description, is_fallback) values (p_name, p_description, p_fallback) returning id into v_id;
  insert into public.brief_template_fields (template_id, key, type, label, help_text, required, visual_optional, options, sort_order)
  select v_id, f ->> 'key', (f ->> 'type')::public.brief_field_type, f ->> 'label', f ->> 'help_text', (f ->> 'required')::boolean,
         (f ->> 'visual_optional')::boolean, f -> 'options', ord::integer * 10
    from jsonb_array_elements(p_fields) with ordinality as x(f, ord);
  insert into public.brief_template_categories (template_id, category_id) select v_id, c.id from public.project_categories c where c.name = any (p_categories);
  perform private.publish_template(v_id);
end; $$;

select private.seed_brief_template('General design brief', 'Optional creative direction for any job. Used when a category has no template of its own.', array[]::text[], true, '[{"key": "creative_intro", "type": "explanation", "label": "Answer as many or as few of these as you like. A mood board can say it all.", "required": false, "visual_optional": false, "options": []}, {"key": "preferred_colours", "type": "long_text", "label": "Colours you''d love to see", "required": false, "visual_optional": true, "options": []}, {"key": "avoid_colours", "type": "long_text", "label": "Colours to avoid", "required": false, "visual_optional": true, "options": []}, {"key": "style_keywords", "type": "short_text", "label": "A few words for the style", "required": false, "visual_optional": true, "options": [], "help_text": "e.g. clean, playful, earthy, premium"}, {"key": "typography_aesthetic", "type": "long_text", "label": "Lettering or overall look you like", "required": false, "visual_optional": true, "options": []}, {"key": "desired_feeling", "type": "long_text", "label": "What feeling should the finished design create?", "required": false, "visual_optional": true, "options": []}, {"key": "dislikes", "type": "long_text", "label": "Examples or styles you don''t like", "required": false, "visual_optional": true, "options": []}]'::jsonb);
select private.seed_brief_template('Logo and brand identity', 'For new logos, refreshes and brand identities.', array['Branding & Identity']::text[], false, '[{"key": "h_business", "type": "heading", "label": "About the business", "required": false, "visual_optional": false, "options": []}, {"key": "business_name", "type": "short_text", "label": "Business or brand name", "required": true, "visual_optional": false, "options": []}, {"key": "tagline", "type": "short_text", "label": "Tagline (if any)", "required": false, "visual_optional": false, "options": []}, {"key": "business_description", "type": "long_text", "label": "What does the business do?", "required": true, "visual_optional": true, "options": []}, {"key": "target_audience", "type": "long_text", "label": "Who are your customers?", "required": true, "visual_optional": true, "options": []}, {"key": "competitors", "type": "long_text", "label": "Main competitors", "required": false, "visual_optional": false, "options": [], "help_text": "Names or website links"}, {"key": "h_look", "type": "heading", "label": "Look and feel", "required": false, "visual_optional": false, "options": []}, {"key": "visual_style", "type": "long_text", "label": "Desired visual style", "required": false, "visual_optional": true, "options": []}, {"key": "preferred_colours", "type": "long_text", "label": "Preferred colours", "required": false, "visual_optional": true, "options": []}, {"key": "avoid_colours", "type": "long_text", "label": "Colours or styles to avoid", "required": false, "visual_optional": true, "options": []}, {"key": "h_use", "type": "heading", "label": "Where it will be used", "required": false, "visual_optional": false, "options": []}, {"key": "intended_uses", "type": "multiple_choice", "label": "Where will the logo appear?", "required": true, "visual_optional": false, "options": ["Website", "Social media", "Signage", "Print", "Packaging", "Merchandise", "Vehicles", "Other"]}, {"key": "logo_formats", "type": "multiple_choice", "label": "Logo versions you need", "required": false, "visual_optional": false, "options": ["Full colour", "Black", "White / reversed", "Icon only", "Horizontal", "Stacked", "Not sure"]}]'::jsonb);
select private.seed_brief_template('Packaging and labels', 'Product packaging, labels and boxes.', array['Packaging & Labels']::text[], false, '[{"key": "product_name", "type": "short_text", "label": "Product name", "required": true, "visual_optional": false, "options": []}, {"key": "product_type", "type": "short_text", "label": "Product type", "required": true, "visual_optional": false, "options": [], "help_text": "e.g. coffee bag, jar label, gift box"}, {"key": "dimensions", "type": "short_text", "label": "Packaging dimensions", "required": true, "visual_optional": false, "options": [], "help_text": "Width × height (× depth) in mm"}, {"key": "dieline", "type": "file_upload", "label": "Dieline or printer template", "required": false, "visual_optional": false, "options": [], "help_text": "Upload it if you have one"}, {"key": "required_wording", "type": "long_text", "label": "Wording that must appear", "required": true, "visual_optional": false, "options": []}, {"key": "product_info", "type": "long_text", "label": "Ingredients and other product information", "required": false, "visual_optional": false, "options": [], "help_text": "Exactly as it must be printed"}, {"key": "net_quantity", "type": "short_text", "label": "Net weight or quantity", "required": false, "visual_optional": false, "options": []}, {"key": "barcode", "type": "short_text", "label": "Barcode or QR code details", "required": false, "visual_optional": false, "options": []}, {"key": "printing_method", "type": "dropdown", "label": "Printing method", "required": false, "visual_optional": false, "options": ["Digital", "Offset", "Flexographic", "Not sure"]}, {"key": "finishing", "type": "multiple_choice", "label": "Finishing preferences", "required": false, "visual_optional": false, "options": ["Matte", "Gloss", "Foil", "Embossing", "Spot UV", "None"]}, {"key": "printer_specs", "type": "long_text", "label": "Printer specifications", "required": false, "visual_optional": false, "options": [], "help_text": "Bleed, colour profile, file format, if the printer supplied them"}, {"key": "intended_market", "type": "short_text", "label": "Where will it be sold?", "required": false, "visual_optional": false, "options": []}, {"key": "look_and_feel", "type": "long_text", "label": "Look and feel", "required": false, "visual_optional": true, "options": []}]'::jsonb);
select private.seed_brief_template('Website design', 'New websites and redesigns.', array['Website & Digital Assets']::text[], false, '[{"key": "no_passwords", "type": "explanation", "label": "Please don''t enter passwords or login details here. If we need access to anything, we''ll arrange it securely.", "required": false, "visual_optional": false, "options": []}, {"key": "business_name", "type": "short_text", "label": "Business name", "required": true, "visual_optional": false, "options": []}, {"key": "website_purpose", "type": "long_text", "label": "What should the website achieve?", "required": true, "visual_optional": true, "options": []}, {"key": "target_audience", "type": "long_text", "label": "Who is it for?", "required": false, "visual_optional": true, "options": []}, {"key": "existing_url", "type": "url", "label": "Existing website address", "required": false, "visual_optional": false, "options": []}, {"key": "domain_owned", "type": "dropdown", "label": "Do you already own the domain name?", "required": true, "visual_optional": false, "options": ["Yes", "No", "Not sure"]}, {"key": "required_pages", "type": "long_text", "label": "Pages you need", "required": true, "visual_optional": false, "options": [], "help_text": "e.g. Home, About, Services, Contact"}, {"key": "functionality", "type": "multiple_choice", "label": "Features you need", "required": false, "visual_optional": false, "options": ["Contact form", "Online booking", "Online shop", "Blog or news", "Newsletter sign-up", "Gallery", "Other"]}, {"key": "content_ready", "type": "dropdown", "label": "Is the content (text and photos) ready?", "required": true, "visual_optional": false, "options": ["All ready", "Some of it", "I need help writing it"]}, {"key": "enquiries", "type": "long_text", "label": "Contact form or enquiry requirements", "required": false, "visual_optional": false, "options": []}, {"key": "ecommerce", "type": "long_text", "label": "Online shop requirements", "required": false, "visual_optional": false, "options": [], "help_text": "Number of products, payments, delivery"}, {"key": "competitor_sites", "type": "long_text", "label": "Competitor websites", "required": false, "visual_optional": false, "options": []}, {"key": "example_sites", "type": "long_text", "label": "Websites you like", "required": false, "visual_optional": true, "options": []}, {"key": "launch_date", "type": "date", "label": "Desired launch date", "required": false, "visual_optional": false, "options": []}]'::jsonb);
select private.seed_brief_template('Social media and digital', 'Social posts, ads and digital campaigns.', array['Social Media & Digital']::text[], false, '[{"key": "platforms", "type": "multiple_choice", "label": "Platforms", "required": true, "visual_optional": false, "options": ["Facebook", "Instagram", "LinkedIn", "TikTok", "Google Business Profile", "Website", "Email"]}, {"key": "campaign_objective", "type": "long_text", "label": "Campaign objective", "required": true, "visual_optional": true, "options": []}, {"key": "audience", "type": "long_text", "label": "Audience", "required": false, "visual_optional": true, "options": []}, {"key": "dimensions", "type": "short_text", "label": "Required sizes", "required": false, "visual_optional": false, "options": [], "help_text": "Leave blank and we''ll use each platform''s standard sizes"}, {"key": "deliverable_count", "type": "number", "label": "How many designs?", "required": true, "visual_optional": false, "options": []}, {"key": "messaging", "type": "long_text", "label": "Campaign messaging", "required": false, "visual_optional": false, "options": []}, {"key": "call_to_action", "type": "short_text", "label": "Call to action", "required": false, "visual_optional": false, "options": [], "help_text": "e.g. Book now, Shop the range"}, {"key": "publishing_deadline", "type": "date", "label": "Publishing deadline", "required": false, "visual_optional": false, "options": []}]'::jsonb);
select private.seed_brief_template('Print advertising and marketing', 'Magazine and newspaper ads, flyers, posters and brochures.', array['Advertising & Marketing','Print Design']::text[], false, '[{"key": "placement", "type": "short_text", "label": "Publication or placement", "required": true, "visual_optional": false, "options": []}, {"key": "dimensions", "type": "short_text", "label": "Artwork size", "required": true, "visual_optional": false, "options": [], "help_text": "Including bleed if the publication specifies it"}, {"key": "print_specs", "type": "long_text", "label": "Print specifications", "required": false, "visual_optional": false, "options": []}, {"key": "required_wording", "type": "long_text", "label": "Wording that must appear", "required": true, "visual_optional": false, "options": []}, {"key": "images_logos", "type": "long_text", "label": "Images and logos to include", "required": false, "visual_optional": false, "options": [], "help_text": "You can attach them in the Files step or pick them from your Brand Hub"}, {"key": "objective", "type": "long_text", "label": "Campaign objective", "required": false, "visual_optional": true, "options": []}, {"key": "submission_deadline", "type": "date", "label": "Submission deadline", "required": true, "visual_optional": false, "options": []}]'::jsonb);
select private.seed_brief_template('Business cards and stationery', 'Business cards, letterheads and stationery.', array['Print Design']::text[], false, '[{"key": "names_titles", "type": "long_text", "label": "Names and job titles", "required": true, "visual_optional": false, "options": [], "help_text": "One person per line"}, {"key": "contact_details", "type": "long_text", "label": "Contact details to include", "required": true, "visual_optional": false, "options": []}, {"key": "items", "type": "multiple_choice", "label": "Items you need", "required": true, "visual_optional": false, "options": ["Business cards", "Letterhead", "Compliments slips", "Envelopes", "Email signature", "Other"]}, {"key": "paper", "type": "dropdown", "label": "Paper or material", "required": false, "visual_optional": false, "options": ["Standard", "Premium / thick", "Recycled", "Not sure"]}, {"key": "finishing", "type": "multiple_choice", "label": "Finishing", "required": false, "visual_optional": false, "options": ["Matte", "Gloss", "Foil", "Rounded corners", "None"]}, {"key": "guidelines_note", "type": "explanation", "label": "Have brand guidelines? Attach them in the Files step or pick them from your Brand Hub.", "required": false, "visual_optional": false, "options": []}]'::jsonb);
select private.seed_brief_template('Wedding and event stationery', 'Invitations, menus, signage and other event stationery.', array['Print Design']::text[], false, '[{"key": "event_type", "type": "dropdown", "label": "Event type", "required": true, "visual_optional": false, "options": ["Wedding", "Birthday", "Corporate event", "Other"]}, {"key": "event_date", "type": "date", "label": "Event date", "required": true, "visual_optional": false, "options": []}, {"key": "venue", "type": "short_text", "label": "Venue", "required": false, "visual_optional": false, "options": []}, {"key": "names", "type": "short_text", "label": "Names to appear", "required": true, "visual_optional": false, "options": []}, {"key": "wording", "type": "long_text", "label": "Wording", "required": true, "visual_optional": false, "options": []}, {"key": "palette", "type": "long_text", "label": "Colour palette", "required": false, "visual_optional": true, "options": []}, {"key": "theme", "type": "long_text", "label": "Visual theme", "required": false, "visual_optional": true, "options": []}, {"key": "items", "type": "multiple_choice", "label": "Stationery you need", "required": true, "visual_optional": false, "options": ["Save the dates", "Invitations", "RSVP cards", "Menus", "Place cards", "Signage", "Thank-you cards"]}, {"key": "delivery_date", "type": "date", "label": "When do you need them?", "required": false, "visual_optional": false, "options": []}]'::jsonb);
drop function private.seed_brief_template(text, text, text[], boolean, jsonb);

-- ---------------------------------------------------------------------------
-- Submission checks template questions; the snapshot keeps exact questions and answers.
-- (Previous definitions with only these additions.)
-- ---------------------------------------------------------------------------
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
  -- Template questions (E2b): pin the applicable version, then check required answers server-side.
  if v_req.brief_template_version_id is null then
    update public.job_requests set brief_template_version_id = private.default_template_version(v_req.category_id)
     where id = v_req.id returning * into v_req;
  end if;
  if cardinality(private.brief_missing(v_req.id)) > 0 then
    raise exception 'request_brief_incomplete' using errcode = 'P0001', detail = array_to_string(private.brief_missing(v_req.id), '; ');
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
    'captured_at', now())
  from public.job_requests j where j.id = p_request;
$$;
