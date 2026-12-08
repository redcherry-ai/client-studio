-- Enhancement E4b — client onboarding checklists. Helpful, optional set-up
-- tasks for a new client. They never block job requests or any other work and
-- are not a legal acknowledgement. Uploads go into the client's Brand Hub.

create table public.onboarding_templates (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 200),
  description  text check (char_length(description) <= 2000),
  archived_at  timestamptz,
  created_by   uuid default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.onboarding_template_items (
  id             uuid primary key default gen_random_uuid(),
  template_id    uuid not null references public.onboarding_templates (id) on delete cascade,
  sort_order     integer not null default 0,
  title          text not null check (char_length(title) between 1 and 200),
  help_text      text check (char_length(help_text) <= 2000),
  kind           text not null default 'task' check (kind in ('task', 'upload', 'confirm')),
  required       boolean not null default true,
  brand_section  public.brand_asset_section,
  check ((kind = 'upload') = (brand_section is not null))
);

-- One assigned checklist for a client organisation; items are snapshotted so
-- later template edits never change what the client was given.
create table public.organisation_onboarding (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id),
  template_id      uuid references public.onboarding_templates (id),
  name             text not null,
  assigned_by      uuid default auth.uid() references public.profiles (id),
  assigned_at      timestamptz not null default now(),
  completed_at     timestamptz,
  unique (id, organisation_id)
);
create unique index organisation_onboarding_one_open on public.organisation_onboarding (organisation_id) where completed_at is null;

create table public.organisation_onboarding_tasks (
  id               uuid primary key default gen_random_uuid(),
  onboarding_id    uuid not null,
  organisation_id  uuid not null,
  sort_order       integer not null default 0,
  title            text not null,
  help_text        text,
  kind             text not null check (kind in ('task', 'upload', 'confirm')),
  required         boolean not null,
  brand_section    public.brand_asset_section,
  status           text not null default 'open' check (status in ('open', 'done', 'skipped')),
  note             text check (char_length(note) <= 2000),
  brand_asset_id   uuid,
  completed_by     uuid references public.profiles (id),
  completed_at     timestamptz,
  foreign key (onboarding_id, organisation_id) references public.organisation_onboarding (id, organisation_id),
  foreign key (brand_asset_id) references public.brand_assets (id),
  check (status <> 'skipped' or not required)
);

alter table public.onboarding_templates enable row level security;
alter table public.onboarding_templates force row level security;
alter table public.onboarding_template_items enable row level security;
alter table public.onboarding_template_items force row level security;
alter table public.organisation_onboarding enable row level security;
alter table public.organisation_onboarding force row level security;
alter table public.organisation_onboarding_tasks enable row level security;
alter table public.organisation_onboarding_tasks force row level security;

grant all on public.onboarding_templates, public.onboarding_template_items, public.organisation_onboarding, public.organisation_onboarding_tasks to service_role;
-- Templates: Red Cherry edits them directly (RLS: administrators only).
grant select, insert, update on public.onboarding_templates to authenticated;
grant select, insert, update, delete on public.onboarding_template_items to authenticated;
create policy onboarding_templates_admin on public.onboarding_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy onboarding_template_items_admin on public.onboarding_template_items for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
-- Assigned checklists: read-only to the organisation's members; changed only through the functions below.
grant select on public.organisation_onboarding, public.organisation_onboarding_tasks to authenticated;
create policy organisation_onboarding_select on public.organisation_onboarding for select to authenticated
  using ((select private.is_admin()) or private.is_org_member(organisation_id));
create policy organisation_onboarding_tasks_select on public.organisation_onboarding_tasks for select to authenticated
  using ((select private.is_admin()) or private.is_org_member(organisation_id));
create trigger no_truncate before truncate on public.organisation_onboarding for each statement execute function private.reject_mutation();
create trigger no_truncate before truncate on public.organisation_onboarding_tasks for each statement execute function private.reject_mutation();

/** Red Cherry gives a client a checklist (snapshot of the template). Creates the client's main Brand Hub if needed. */
create or replace function public.assign_onboarding(p_organisation_id uuid, p_template_id uuid)
returns public.organisation_onboarding
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t public.onboarding_templates;
  v_org public.organisations;
  v_o public.organisation_onboarding;
  v_m record;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_org from public.organisations where id = p_organisation_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_t from public.onboarding_templates where id = p_template_id and archived_at is null;
  if not found then raise exception 'template_not_found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.onboarding_template_items where template_id = v_t.id) then raise exception 'template_empty' using errcode = '22023'; end if;
  if exists (select 1 from public.organisation_onboarding where organisation_id = v_org.id and completed_at is null) then
    raise exception 'onboarding_already_open' using errcode = 'P0001';
  end if;
  insert into public.organisation_onboarding (organisation_id, template_id, name) values (v_org.id, v_t.id, v_t.name) returning * into v_o;
  insert into public.organisation_onboarding_tasks (onboarding_id, organisation_id, sort_order, title, help_text, kind, required, brand_section)
  select v_o.id, v_org.id, i.sort_order, i.title, i.help_text, i.kind, i.required, i.brand_section
    from public.onboarding_template_items i where i.template_id = v_t.id;
  if exists (select 1 from public.onboarding_template_items where template_id = v_t.id and kind = 'upload')
     and not exists (select 1 from public.brand_profiles where organisation_id = v_org.id and archived_at is null) then
    insert into public.brand_profiles (organisation_id, name, is_default) values (v_org.id, v_org.name, true);
  end if;
  perform private.log_activity('onboarding.assigned', 'organisation_onboarding', v_o.id::text, v_org.id, null, jsonb_build_object('name', v_o.name), true);
  for v_m in select m.user_id from public.organisation_memberships m join public.profiles p on p.id = m.user_id
              where m.organisation_id = v_org.id and m.status = 'active' and m.role = 'client_manager' and p.status = 'active' loop
    perform private.notify_user(v_m.user_id, 'onboarding.assigned', 'client_onboarding_assigned', v_org.id, null,
      jsonb_build_object('organisation_name', v_org.name, 'checklist_name', v_o.name,
                         'tasks', (select count(*) from public.organisation_onboarding_tasks where onboarding_id = v_o.id)),
      'onboarding:' || v_o.id::text);
  end loop;
  return v_o;
end;
$$;

/** Client managers (or Red Cherry on their behalf) complete, skip (optional items only) or reopen a task. */
create or replace function public.update_onboarding_task(p_task_id uuid, p_status text, p_note text default null, p_brand_asset_id uuid default null)
returns public.organisation_onboarding_tasks
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t public.organisation_onboarding_tasks;
  v_o public.organisation_onboarding;
  v_done boolean;
begin
  if auth.uid() is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_t from public.organisation_onboarding_tasks where id = p_task_id for update;
  if not found or not (private.is_admin() or private.is_org_member(v_t.organisation_id)) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (private.is_admin() or private.is_org_manager(v_t.organisation_id)) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_status not in ('open', 'done', 'skipped') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if p_status = 'skipped' and v_t.required then raise exception 'required_task' using errcode = '22023'; end if;
  if p_brand_asset_id is not null and not exists (select 1 from public.brand_assets a where a.id = p_brand_asset_id and a.organisation_id = v_t.organisation_id) then
    raise exception 'invalid_brand_asset' using errcode = '42501';
  end if;
  if p_status = 'done' and v_t.kind = 'upload' and coalesce(p_brand_asset_id, v_t.brand_asset_id) is null then
    raise exception 'upload_required' using errcode = '22023';
  end if;
  select * into v_o from public.organisation_onboarding where id = v_t.onboarding_id for update;
  update public.organisation_onboarding_tasks
     set status = p_status,
         note = coalesce(nullif(btrim(p_note), ''), note),
         brand_asset_id = coalesce(p_brand_asset_id, brand_asset_id),
         completed_by = case when p_status = 'open' then null else auth.uid() end,
         completed_at = case when p_status = 'open' then null else now() end
   where id = v_t.id returning * into v_t;

  v_done := not exists (select 1 from public.organisation_onboarding_tasks where onboarding_id = v_o.id and status = 'open');
  if v_done and v_o.completed_at is null then
    update public.organisation_onboarding set completed_at = now() where id = v_o.id;
    perform private.log_activity('onboarding.completed', 'organisation_onboarding', v_o.id::text, v_o.organisation_id, null, jsonb_build_object('name', v_o.name), true);
    perform private.notify_admins('onboarding.completed', 'admin_onboarding_completed', v_o.organisation_id, null,
      jsonb_build_object('organisation_id', v_o.organisation_id, 'organisation_name', (select name from public.organisations where id = v_o.organisation_id), 'checklist_name', v_o.name),
      'onboarding-done:' || v_o.id::text);
  elsif not v_done and v_o.completed_at is not null then
    update public.organisation_onboarding set completed_at = null where id = v_o.id;
  end if;
  perform private.log_activity('onboarding.task_' || p_status, 'organisation_onboarding_tasks', v_t.id::text, v_t.organisation_id, null,
    jsonb_build_object('title', v_t.title), true);
  return v_t;
end;
$$;

revoke execute on function public.assign_onboarding(uuid, uuid), public.update_onboarding_task(uuid, text, text, uuid) from public, anon;
grant execute on function public.assign_onboarding(uuid, uuid), public.update_onboarding_task(uuid, text, text, uuid) to authenticated;

-- Starter template.
insert into public.onboarding_templates (name, description, created_by)
values ('New client welcome', 'A few things that help Red Cherry get started. Nothing here stops you sending job requests.', null);
insert into public.onboarding_template_items (template_id, sort_order, title, help_text, kind, required, brand_section)
select t.id, x.n, x.title, x.help, x.kind, x.req, x.section::public.brand_asset_section
  from public.onboarding_templates t,
       (values (1, 'Upload your logo', 'The best version you have: vector (AI, EPS, SVG or PDF) if possible, otherwise a large PNG.', 'upload', true, 'logo'),
               (2, 'Upload brand guidelines (if you have them)', 'A style guide or brand book helps us stay consistent.', 'upload', false, 'guideline'),
               (3, 'Tell us who approves work', 'Let us know who should sign off artwork, so we can set up approvals for them.', 'task', true, null),
               (4, 'Check your billing contact', 'Who should receive quotes and invoices?', 'task', true, null),
               (5, 'Read how reviews and approvals work', 'A quick overview of giving feedback and approving proofs in Client Studio.', 'confirm', false, null)
       ) as x(n, title, help, kind, req, section)
 where t.name = 'New client welcome';
