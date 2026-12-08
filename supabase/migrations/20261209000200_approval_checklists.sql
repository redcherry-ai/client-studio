-- Enhancement E3a (spec v1.5 §7) — custom approval checklists.
--
-- * Red Cherry builds reusable checklists (client or internal audience): items,
--   required/optional, "Not applicable" allowed, reason required for N/A, notes.
--   Publishing freezes the items into an immutable version.
-- * Each category can have a default client and internal checklist (decision
--   F4); a proof can use a different one, chosen before publishing.
-- * The applicable checklists are FROZEN on each proof version when it is
--   published. Later template changes apply to the next version only, so a
--   version's checklist (and every approval of it) never changes.
-- * Approving requires every required item to be confirmed (or marked N/A with
--   a reason where allowed). This is checked in the database inside the same
--   transaction as the approval; responses are stored with the approval.
-- * Checklists support, and do not replace, technical preflight, regulatory
--   compliance assessment or professional quality assurance.

create table public.approval_checklist_templates (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 2 and 120),
  description        text check (char_length(description) <= 1000),
  audience           text not null check (audience in ('client', 'internal')),
  status             public.brief_template_status not null default 'draft',
  current_version_id uuid,
  created_by         uuid default auth.uid() references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger touch before update on public.approval_checklist_templates for each row execute function private.touch_updated_at();
create trigger audit after insert or update on public.approval_checklist_templates for each row execute function private.audit_row();

create table public.approval_checklist_items (
  id                 uuid primary key default gen_random_uuid(),
  template_id        uuid not null references public.approval_checklist_templates (id) on delete cascade,
  label              text not null check (char_length(label) between 1 and 300),
  notes              text check (char_length(notes) <= 1000),
  required           boolean not null default true,
  allow_na           boolean not null default false,
  na_reason_required boolean not null default false,
  sort_order         integer not null default 0
);
create or replace function private.touch_checklist() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.approval_checklist_templates set updated_at = now() where id = coalesce(new.template_id, old.template_id);
  return null;
end; $$;
create trigger touch_checklist after insert or update or delete on public.approval_checklist_items for each row execute function private.touch_checklist();

create table public.approval_checklist_versions (
  id             uuid primary key default gen_random_uuid(),
  template_id    uuid not null references public.approval_checklist_templates (id),
  version_number integer not null check (version_number > 0),
  name           text not null,
  audience       text not null check (audience in ('client', 'internal')),
  items          jsonb not null check (jsonb_typeof(items) = 'array'),
  published_by   uuid references public.profiles (id),
  published_at   timestamptz not null default now(),
  unique (template_id, version_number)
);
create trigger append_only before update or delete on public.approval_checklist_versions for each row execute function private.reject_mutation();
alter table public.approval_checklist_templates add constraint approval_checklist_current_fk foreign key (current_version_id) references public.approval_checklist_versions (id);

create table public.approval_checklist_category_defaults (
  category_id uuid not null references public.project_categories (id) on delete cascade,
  audience    text not null check (audience in ('client', 'internal')),
  template_id uuid not null references public.approval_checklist_templates (id) on delete cascade,
  primary key (category_id, audience)
);
create trigger audit after insert or update or delete on public.approval_checklist_category_defaults for each row execute function private.audit_row();

alter table public.proof_packages
  add column client_checklist_template_id uuid references public.approval_checklist_templates (id),
  add column internal_checklist_template_id uuid references public.approval_checklist_templates (id);
grant update (client_checklist_template_id, internal_checklist_template_id) on public.proof_packages to authenticated;  -- admins only (RLS)

alter table public.artwork_versions
  add column client_checklist_version_id uuid references public.approval_checklist_versions (id),
  add column internal_checklist_version_id uuid references public.approval_checklist_versions (id);

create table public.approval_checklist_responses (
  approval_id          uuid primary key,
  organisation_id      uuid not null,
  checklist_version_id uuid not null references public.approval_checklist_versions (id),
  responses            jsonb not null check (jsonb_typeof(responses) = 'array'),
  created_at           timestamptz not null default now(),
  foreign key (approval_id, organisation_id) references public.artwork_approvals (id, organisation_id)
);
create trigger append_only before update or delete on public.approval_checklist_responses for each row execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['approval_checklist_templates', 'approval_checklist_items', 'approval_checklist_versions',
                           'approval_checklist_category_defaults', 'approval_checklist_responses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy checklist_templates_admin on public.approval_checklist_templates for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
grant insert (name, description, audience), update (name, description) on public.approval_checklist_templates to authenticated;
create policy checklist_items_admin on public.approval_checklist_items for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
grant insert, update, delete on public.approval_checklist_items to authenticated;
create policy checklist_defaults_admin on public.approval_checklist_category_defaults for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
grant insert, update, delete on public.approval_checklist_category_defaults to authenticated;
-- Clients see the CLIENT checklist frozen on a published version they can see; internal ones are Red Cherry-only.
create policy checklist_versions_select on public.approval_checklist_versions for select to authenticated using (
  (select private.is_admin())
  or (audience = 'client' and exists (select 1 from public.artwork_versions v
        where v.client_checklist_version_id = approval_checklist_versions.id and v.status <> 'draft' and private.can_access_project(v.project_id))));
create policy checklist_responses_select on public.approval_checklist_responses for select to authenticated using (
  (select private.is_admin())
  or exists (select 1 from public.artwork_approvals a where a.id = approval_id and a.approval_type <> 'internal' and private.can_access_project(a.project_id)));

-- ---------------------------------------------------------------------------
-- Publishing checklists; which checklist applies; validating responses
-- ---------------------------------------------------------------------------
create or replace function private.publish_checklist(p_template_id uuid)
returns public.approval_checklist_templates
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t public.approval_checklist_templates;
  v_items jsonb;
  v_version uuid;
begin
  select * into v_t from public.approval_checklist_templates where id = p_template_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', 'item_' || ord, 'label', label, 'notes', notes, 'required', required,
                                                'allow_na', allow_na, 'na_reason_required', na_reason_required) order by ord), '[]'::jsonb)
    into v_items
    from (select *, row_number() over (order by sort_order, label) as ord from public.approval_checklist_items where template_id = v_t.id) x;
  if jsonb_array_length(v_items) = 0 then raise exception 'checklist_has_no_items' using errcode = 'P0001'; end if;
  insert into public.approval_checklist_versions (template_id, version_number, name, audience, items, published_by)
  values (v_t.id, (select coalesce(max(version_number), 0) + 1 from public.approval_checklist_versions where template_id = v_t.id),
          v_t.name, v_t.audience, v_items, auth.uid())
  returning id into v_version;
  update public.approval_checklist_templates set status = 'published', current_version_id = v_version where id = v_t.id returning * into v_t;
  perform private.log_activity('approval_checklist.published', 'approval_checklist_templates', v_t.id::text, null, null,
    jsonb_build_object('name', v_t.name, 'audience', v_t.audience, 'version_id', v_version));
  return v_t;
end;
$$;
revoke execute on function private.publish_checklist(uuid) from public, anon, authenticated;

create or replace function public.publish_approval_checklist(p_template_id uuid)
returns public.approval_checklist_templates
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  return private.publish_checklist(p_template_id);
end; $$;

create or replace function public.set_approval_checklist_archived(p_template_id uuid, p_archived boolean)
returns public.approval_checklist_templates
language plpgsql security definer set search_path = '' as $$
declare v_t public.approval_checklist_templates;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.approval_checklist_templates
     set status = case when p_archived then 'archived'::public.brief_template_status
                       when current_version_id is not null then 'published'::public.brief_template_status else 'draft'::public.brief_template_status end
   where id = p_template_id returning * into v_t;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  return v_t;
end; $$;

-- The checklist version that applies to a package now: its own choice, else the category default.
create or replace function private.checklist_version_for(p_package uuid, p_audience text)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select t.current_version_id
    from public.proof_packages p
    join public.projects pr on pr.id = p.project_id
    join public.approval_checklist_templates t
      on t.id = coalesce(case when p_audience = 'client' then p.client_checklist_template_id else p.internal_checklist_template_id end,
                         (select d.template_id from public.approval_checklist_category_defaults d where d.category_id = pr.category_id and d.audience = p_audience))
   where p.id = p_package and t.status = 'published' and t.audience = p_audience;
$$;
revoke execute on function private.checklist_version_for(uuid, text) from public, anon, authenticated;

-- Responses: {"item_1": {"value": "checked"}, "item_2": {"value": "na", "reason": "…"}}.
-- Nothing is pre-selected: a missing or unchecked required item is refused.
create or replace function private.validate_checklist(p_version uuid, p_responses jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  i jsonb;
  v_r jsonb;
  v_value text;
  v_reason text;
  v_out jsonb := '[]'::jsonb;
begin
  select items into v_items from public.approval_checklist_versions where id = p_version;
  if p_responses is not null and jsonb_typeof(p_responses) <> 'object' then raise exception 'checklist_invalid' using errcode = '22023'; end if;
  for i in select * from jsonb_array_elements(v_items) loop
    v_r := coalesce(p_responses, '{}'::jsonb) -> (i ->> 'key');
    v_value := coalesce(v_r ->> 'value', 'unchecked');
    v_reason := nullif(btrim(coalesce(v_r ->> 'reason', '')), '');
    if v_value not in ('checked', 'na', 'unchecked') then raise exception 'checklist_invalid' using errcode = '22023', detail = i ->> 'label'; end if;
    if v_value = 'na' and not (i ->> 'allow_na')::boolean then raise exception 'checklist_na_not_allowed' using errcode = 'P0001', detail = i ->> 'label'; end if;
    if v_value = 'na' and (i ->> 'na_reason_required')::boolean and v_reason is null then
      raise exception 'checklist_reason_required' using errcode = 'P0001', detail = i ->> 'label';
    end if;
    if v_value = 'unchecked' and (i ->> 'required')::boolean then raise exception 'checklist_incomplete' using errcode = 'P0001', detail = i ->> 'label'; end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('key', i ->> 'key', 'label', i ->> 'label', 'required', (i ->> 'required')::boolean,
                                                          'response', v_value, 'reason', case when v_value = 'na' then left(v_reason, 500) end));
  end loop;
  return v_out;
end;
$$;
revoke execute on function private.validate_checklist(uuid, jsonb) from public, anon, authenticated;

revoke execute on function public.publish_approval_checklist(uuid), public.set_approval_checklist_archived(uuid, boolean) from public, anon;
grant execute on function public.publish_approval_checklist(uuid), public.set_approval_checklist_archived(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Starter checklists (editable) and category defaults (decision F4)
-- ---------------------------------------------------------------------------
create or replace function private.seed_checklist(p_name text, p_audience text, p_categories text[], p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.approval_checklist_templates (name, audience) values (p_name, p_audience) returning id into v_id;
  insert into public.approval_checklist_items (template_id, label, notes, required, allow_na, na_reason_required, sort_order)
  select v_id, i ->> 'label', i ->> 'notes', (i ->> 'required')::boolean, (i ->> 'allow_na')::boolean, (i ->> 'na_reason_required')::boolean, ord::integer * 10
    from jsonb_array_elements(p_items) with ordinality as x(i, ord);
  perform private.publish_checklist(v_id);
  insert into public.approval_checklist_category_defaults (category_id, audience, template_id)
  select c.id, p_audience, v_id from public.project_categories c where c.name = any (p_categories);
end; $$;
select private.seed_checklist('Packaging approval checklist', 'client', array['Packaging & Labels']::text[], '[{"label": "Product name is correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Brand and logo are correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "All wording and spelling have been checked", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Ingredients and supplied product information are correct", "required": true, "allow_na": true, "na_reason_required": true, "notes": null}, {"label": "Net weight or quantity is correct", "required": true, "allow_na": true, "na_reason_required": true, "notes": null}, {"label": "Barcode or QR code information has been checked", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Artwork dimensions are correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Required information has been reviewed", "required": true, "allow_na": false, "na_reason_required": false, "notes": "e.g. allergens, country of origin, recycling marks — whatever applies to your product"}]'::jsonb);
select private.seed_checklist('Website approval checklist', 'client', array['Website & Digital Assets']::text[], '[{"label": "Homepage content is correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Business details are correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Contact information is correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Navigation and links have been reviewed", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Mobile layout has been reviewed", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Required pages are present", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Forms have been reviewed", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Agreed content is approved", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}]'::jsonb);
select private.seed_checklist('Print approval checklist', 'client', array['Print Design','Advertising & Marketing']::text[], '[{"label": "All text has been reviewed", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Contact details are correct", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Images and logos are correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Artwork dimensions are correct", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Intended print specifications have been reviewed", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}]'::jsonb);
select private.seed_checklist('Red Cherry pre-release check', 'internal', array['Branding & Identity','Graphic Design','Packaging & Labels','Print Design','Social Media & Digital','Advertising & Marketing','Website & Digital Assets','Other']::text[], '[{"label": "Copy checked against the client''s supplied wording", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Spelling and punctuation proofread", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}, {"label": "Dimensions, bleed and safe area match the specification", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Colour mode and profile suit the output (CMYK / RGB)", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Fonts outlined or embedded; images at suitable resolution", "required": true, "allow_na": true, "na_reason_required": false, "notes": null}, {"label": "Files named and versioned correctly", "required": true, "allow_na": false, "na_reason_required": false, "notes": null}]'::jsonb);
drop function private.seed_checklist(text, text, text[], jsonb);

-- ---------------------------------------------------------------------------
-- Published versions keep their frozen checklists (guard extended);
-- publishing freezes them; approvals validate and store responses.
-- (Previous definitions with only these additions.)
-- ---------------------------------------------------------------------------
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
      new.preview_url, new.deployment_ref, new.source_revision, new.client_checklist_version_id, new.internal_checklist_version_id)
     is distinct from
     (old.proof_package_id, old.organisation_id, old.project_id, old.version_number, old.file_id, old.notes,
      old.created_by, old.created_at, old.published_at, old.published_by, old.requested_review_date, old.publish_key,
      old.preview_url, old.deployment_ref, old.source_revision, old.client_checklist_version_id, old.internal_checklist_version_id) then
    raise exception 'published_artwork_is_immutable' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'published' and new.status in ('superseded', 'withdrawn')) then
    raise exception 'invalid_version_transition' using errcode = '42501';
  end if;
  return new;
end;
$$;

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
         review_status = 'awaiting_review', publish_key = p_idempotency_key,
         -- E3a: freeze the approval checklists that apply to this version.
         client_checklist_version_id = private.checklist_version_for(v_pkg.id, 'client'),
         internal_checklist_version_id = private.checklist_version_for(v_pkg.id, 'internal')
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

-- The approval functions gain a checklist argument (old signatures replaced).
drop function public.approve_artwork(uuid, text, boolean, uuid);
drop function public.approve_internally(uuid, text, boolean, uuid);
create or replace function public.approve_artwork(
  p_artwork_version_id uuid, p_declaration_version text, p_confirmed boolean, p_idempotency_key uuid, p_checklist jsonb default null
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects; v_lock record;
  v_decl public.approval_declarations;
  v_permission uuid;
  v_checklist jsonb;
  v_result public.artwork_approvals;
begin
  if v_uid is null or not private.session_ok() or private.is_admin() then raise exception 'approval_not_authorised' using errcode = '42501'; end if;
  if p_confirmed is distinct from true then raise exception 'approval_not_confirmed' using errcode = 'P0001'; end if;
  if p_idempotency_key is null then raise exception 'approval_idempotency_key_required' using errcode = 'P0001'; end if;

  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.approver_id = v_uid and v_existing.artwork_version_id = p_artwork_version_id then return v_existing; end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.artwork_versions v where v.id = p_artwork_version_id and private.can_access_project(v.project_id)) then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;

  select * into v_lock from private.lock_for_approval(p_artwork_version_id);
  v_ver := v_lock.o_ver; v_pkg := v_lock.o_pkg; v_project := v_lock.o_project;
  if v_ver.status <> 'published' or v_pkg.current_version_id is distinct from v_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  -- A simultaneous retry may have completed while we waited.
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  -- Already signed off (by anyone, simultaneously or recorded): the record stands; no second state change.
  select * into v_existing from public.artwork_approvals where artwork_version_id = v_ver.id and approval_type in ('client', 'client_recorded');
  if found then return v_existing; end if;

  v_permission := private.active_approval_permission_for_version(v_ver.id, v_uid);
  if v_permission is null then raise exception 'approval_not_authorised' using errcode = '42501'; end if;
  perform private.check_approvable(v_ver, v_pkg, v_project);

  select * into v_decl from public.approval_declarations
   where version = p_declaration_version and is_current and kind = case when v_pkg.proof_type = 'website_preview' then 'website_client' else 'client' end;
  if not found then raise exception 'approval_declaration_outdated' using errcode = 'P0001'; end if;
  -- E3a: the client checklist frozen on this version must be completed (validated here, not in the browser).
  if v_ver.client_checklist_version_id is not null then
    v_checklist := private.validate_checklist(v_ver.client_checklist_version_id, p_checklist);
  end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, permission_id, declaration_version, declaration_text, project_title,
    version_number, artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation,
    website_preview_url, website_deployment_ref
  ) values (
    v_ver.organisation_id, v_ver.project_id, v_ver.id, v_uid, v_permission, v_decl.version, v_decl.body, v_project.title,
    v_ver.version_number,
    coalesce((select string_agg(coalesce(vf.original_filename, f.original_filename), ', ' order by vf.sort_order, f.original_filename) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id),
             v_pkg.title),
    (select coalesce(vf.sha256, f.sha256) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id order by vf.sort_order, f.original_filename limit 1),
    p_idempotency_key, 'client', 'designated_client_approver', jsonb_build_object('confirmed', true, 'at', now()),
    v_ver.preview_url, v_ver.deployment_ref
  ) returning * into v_result;
  if v_checklist is not null then
    insert into public.approval_checklist_responses (approval_id, organisation_id, checklist_version_id, responses)
    values (v_result.id, v_result.organisation_id, v_ver.client_checklist_version_id, v_checklist);
  end if;
  perform private.finish_approval(v_result, v_ver, v_pkg, v_project);
  return v_result;
end;
$$;

create or replace function public.approve_internally(
  p_artwork_version_id uuid, p_declaration_version text, p_confirmed boolean, p_idempotency_key uuid, p_checklist jsonb default null
) returns public.artwork_approvals
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.artwork_approvals;
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects; v_lock record;
  v_decl public.approval_declarations;
  v_result public.artwork_approvals;
  v_checklist jsonb;
begin
  if not private.is_admin() or not exists (select 1 from public.profiles where id = v_uid and can_approve_internally and status = 'active') then
    raise exception 'approval_not_authorised' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true then raise exception 'approval_not_confirmed' using errcode = 'P0001'; end if;
  if p_idempotency_key is null then raise exception 'approval_idempotency_key_required' using errcode = 'P0001'; end if;
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then
    if v_existing.approver_id = v_uid and v_existing.artwork_version_id = p_artwork_version_id then return v_existing; end if;
    raise exception 'approval_idempotency_conflict' using errcode = 'P0001';
  end if;

  select * into v_lock from private.lock_for_approval(p_artwork_version_id);
  v_ver := v_lock.o_ver; v_pkg := v_lock.o_pkg; v_project := v_lock.o_project;
  if v_ver.status <> 'published' or v_pkg.current_version_id is distinct from v_ver.id then
    raise exception 'approval_version_not_current' using errcode = 'P0001';
  end if;
  select * into v_existing from public.artwork_approvals where idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;
  select * into v_existing from public.artwork_approvals where artwork_version_id = v_ver.id and approval_type = 'internal';
  if found then return v_existing; end if;
  perform private.check_approvable(v_ver, v_pkg, v_project);
  select * into v_decl from public.approval_declarations
   where version = p_declaration_version and is_current and kind = case when v_pkg.proof_type = 'website_preview' then 'website_internal' else 'internal' end;
  if not found then raise exception 'approval_declaration_outdated' using errcode = 'P0001'; end if;
  if v_ver.internal_checklist_version_id is not null then
    v_checklist := private.validate_checklist(v_ver.internal_checklist_version_id, p_checklist);
  end if;

  insert into public.artwork_approvals (
    organisation_id, project_id, artwork_version_id, approver_id, declaration_version, declaration_text, project_title, version_number,
    artwork_filename, artwork_sha256, idempotency_key, approval_type, approver_role, confirmation, website_preview_url, website_deployment_ref
  ) values (
    v_ver.organisation_id, v_ver.project_id, v_ver.id, v_uid, v_decl.version, v_decl.body, v_project.title, v_ver.version_number,
    coalesce((select string_agg(coalesce(vf.original_filename, f.original_filename), ', ' order by vf.sort_order, f.original_filename) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id), v_pkg.title),
    (select coalesce(vf.sha256, f.sha256) from public.artwork_version_files vf join public.project_files f on f.id = vf.file_id where vf.artwork_version_id = v_ver.id order by vf.sort_order, f.original_filename limit 1),
    p_idempotency_key, 'internal', 'red_cherry_administrator', jsonb_build_object('confirmed', true, 'at', now()),
    v_ver.preview_url, v_ver.deployment_ref
  ) returning * into v_result;
  if v_checklist is not null then
    insert into public.approval_checklist_responses (approval_id, organisation_id, checklist_version_id, responses)
    values (v_result.id, v_result.organisation_id, v_ver.internal_checklist_version_id, v_checklist);
  end if;
  perform private.finish_approval(v_result, v_ver, v_pkg, v_project);
  return v_result;
end;
$$;

revoke execute on function public.approve_artwork(uuid, text, boolean, uuid, jsonb), public.approve_internally(uuid, text, boolean, uuid, jsonb) from public, anon;
grant execute on function public.approve_artwork(uuid, text, boolean, uuid, jsonb), public.approve_internally(uuid, text, boolean, uuid, jsonb) to authenticated;
