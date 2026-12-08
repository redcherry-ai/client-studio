-- =============================================================================
-- Migration 040 — review reminders (Enhancement E4d, decision F5)
--
-- A published proof with a requested review date gets reminder emails on the
-- organisation's schedule (default: on the date, then 3 and 7 days overdue;
-- at most three steps). Red Cherry can change the steps for one proof, pause
-- them, or send one by hand. Each scheduled step is a durable row, so it can
-- never be sent twice; eligibility is re-checked in the same transaction as
-- each send. Dates use Pacific/Auckland, and emails go out only during the
-- New Zealand working day (09:00–17:59). A pg_cron job runs every hour.
--
-- Recipients (F5): the proof's chosen reviewers, or everyone on the project.
-- Designated approvers get the approval reminder; everyone else the review one.
-- Paused projects, closed organisations and deactivated people are skipped.
-- A Red Cherry internal approval does not stop client reminders: only the
-- version leaving "awaiting review" (approved, changes requested, superseded)
-- does.
-- =============================================================================

alter table public.organisations
  add column reminders_enabled boolean not null default true,
  add column reminder_steps smallint[] not null default '{0,3,7}'
    check (cardinality(reminder_steps) between 1 and 3 and 0 <= all (reminder_steps) and 30 >= all (reminder_steps));

alter table public.proof_packages
  add column reminder_steps smallint[]
    check (reminder_steps is null or (cardinality(reminder_steps) between 1 and 3 and 0 <= all (reminder_steps) and 30 >= all (reminder_steps))),
  add column reminders_paused boolean not null default false;

create table public.proof_reminders (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null,
  project_id          uuid not null,
  proof_package_id    uuid not null,
  artwork_version_id  uuid not null,
  kind                text not null check (kind in ('scheduled', 'manual')),
  step                smallint check ((kind = 'scheduled') = (step is not null)),   -- days after the review date
  review_date         date,
  outcome             text not null check (outcome in ('sent', 'skipped_no_recipients', 'skipped_later_step')),
  recipients          integer not null default 0 check (recipients >= 0),
  created_by          uuid references public.profiles (id),            -- null = the scheduled job
  created_at          timestamptz not null default now(),
  foreign key (artwork_version_id, organisation_id) references public.artwork_versions (id, organisation_id),
  foreign key (proof_package_id, organisation_id) references public.proof_packages (id, organisation_id)
);
create unique index proof_reminders_one_per_step on public.proof_reminders (artwork_version_id, step) where kind = 'scheduled';
create index on public.proof_reminders (proof_package_id, created_at desc);
create trigger proof_reminders_append_only before update or delete on public.proof_reminders
  for each row execute function private.reject_mutation();
create trigger proof_reminders_no_truncate before truncate on public.proof_reminders
  for each statement execute function private.reject_mutation();
alter table public.proof_reminders enable row level security;
alter table public.proof_reminders force row level security;
grant select on public.proof_reminders to authenticated;
grant all on public.proof_reminders to service_role;
create policy proof_reminders_admin_read on public.proof_reminders for select to authenticated using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- Who would be reminded about this version right now.
-- -----------------------------------------------------------------------------
create or replace function private.reminder_recipients(p_version uuid)
returns table (user_id uuid, email text, is_approver boolean)
language sql stable security definer
set search_path = ''
as $$
  with v as (
    select av.id, av.project_id, av.proof_package_id, pj.organisation_id
      from public.artwork_versions av join public.projects pj on pj.id = av.project_id
     where av.id = p_version
  ), chosen as (
    select exists (select 1 from public.proof_package_reviewers r join v on r.proof_package_id = v.proof_package_id) as any_chosen
  )
  select pr.id, pr.email, private.active_approval_permission(v.project_id, pr.id) is not null
    from v
    cross join chosen
    join public.organisations o on o.id = v.organisation_id and o.status = 'active'
    join public.organisation_memberships m on m.organisation_id = v.organisation_id and m.status = 'active'
    join public.profiles pr on pr.id = m.user_id and pr.status = 'active' and not pr.is_admin
   where (m.role = 'client_manager' or exists (select 1 from public.project_memberships pm where pm.project_id = v.project_id and pm.user_id = m.user_id))
     and (not chosen.any_chosen
          or exists (select 1 from public.proof_package_reviewers r where r.proof_package_id = v.proof_package_id and r.user_id = pr.id));
$$;
revoke execute on function private.reminder_recipients(uuid) from public, anon, authenticated;

-- Why a version is NOT eligible for a reminder (null = eligible). Scheduled
-- sends also need reminders switched on and not paused; manual sends do not.
create or replace function private.reminder_block(p_version uuid, p_scheduled boolean)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when av.id is null then 'not_found'
    when av.status <> 'published' or av.review_status <> 'awaiting_review' or pk.status <> 'awaiting_client_review' then 'not_awaiting_review'
    when pj.status in ('on_hold', 'archived', 'declined', 'completed') then 'project_paused'
    when o.status <> 'active' then 'organisation_inactive'
    when p_scheduled and not o.reminders_enabled then 'reminders_off'
    when p_scheduled and pk.reminders_paused then 'reminders_paused'
    when p_scheduled and av.requested_review_date is null then 'no_review_date'
  end
  from (select p_version as id) x
  left join public.artwork_versions av on av.id = x.id
  left join public.proof_packages pk on pk.id = av.proof_package_id
  left join public.projects pj on pj.id = av.project_id
  left join public.organisations o on o.id = av.organisation_id;
$$;
revoke execute on function private.reminder_block(uuid, boolean) from public, anon, authenticated;

-- Queue the emails for one reminder; returns how many people it went to.
create or replace function private.send_reminder(p_reminder uuid, p_version uuid, p_overdue integer)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ver public.artwork_versions; v_pkg public.proof_packages; v_project public.projects;
  v_payload jsonb; v_count integer := 0; r record;
begin
  select * into v_ver from public.artwork_versions where id = p_version;
  select * into v_pkg from public.proof_packages where id = v_ver.proof_package_id;
  select * into v_project from public.projects where id = v_ver.project_id;
  v_payload := jsonb_build_object(
    'project_id', v_project.id, 'project_title', v_project.title, 'proof_package_id', v_pkg.id, 'package_title', v_pkg.title,
    'proof_type', v_pkg.proof_type, 'version_number', v_ver.version_number, 'requested_review_date', v_ver.requested_review_date,
    'days_overdue', p_overdue);
  for r in select * from private.reminder_recipients(p_version) loop
    perform private.enqueue_notification('proof.reminder',
      case when r.is_approver then 'client_approval_reminder' else 'client_review_reminder' end,
      r.user_id, r.email, v_ver.organisation_id, v_project.id, v_payload,
      'reminder:' || p_reminder::text || ':' || r.user_id::text);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke execute on function private.send_reminder(uuid, uuid, integer) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The hourly job (pg_cron; also callable by the service role, with a clock
-- override so tests can run any day and hour).
-- -----------------------------------------------------------------------------
create or replace function public.run_review_reminders(p_now timestamptz default now())
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Pacific/Auckland';
  v_today date := v_local::date;
  v record; v_step smallint; v_due smallint; v_id uuid; v_n integer;
  v_sent integer := 0; v_skipped integer := 0;
begin
  if extract(hour from v_local) not between 9 and 17 then
    return jsonb_build_object('sent', 0, 'skipped', 0, 'outside_hours', true);
  end if;

  for v in
    select av.id, av.organisation_id, av.project_id, av.proof_package_id, av.requested_review_date,
           coalesce(pk.reminder_steps, o.reminder_steps) as steps
      from public.artwork_versions av
      join public.proof_packages pk on pk.id = av.proof_package_id
      join public.organisations o on o.id = av.organisation_id
     where av.status = 'published' and av.review_status = 'awaiting_review'
       and av.requested_review_date is not null and av.requested_review_date <= v_today
  loop
    -- Lock the version so two runs cannot interleave, then re-check eligibility.
    perform 1 from public.artwork_versions where id = v.id for update;
    continue when private.reminder_block(v.id, true) is not null;

    -- The latest step that has fallen due and has not been handled.
    select max(s) into v_due from unnest(v.steps) s where v.requested_review_date + s <= v_today;
    continue when v_due is null
      or exists (select 1 from public.proof_reminders where artwork_version_id = v.id and kind = 'scheduled' and step >= v_due);

    -- Earlier steps missed (e.g. the review date was set in the past) are recorded, not sent.
    foreach v_step in array v.steps loop
      if v_step < v_due then
        insert into public.proof_reminders (organisation_id, project_id, proof_package_id, artwork_version_id, kind, step, review_date, outcome)
        values (v.organisation_id, v.project_id, v.proof_package_id, v.id, 'scheduled', v_step, v.requested_review_date, 'skipped_later_step')
        on conflict do nothing;
      end if;
    end loop;

    select count(*) into v_n from private.reminder_recipients(v.id);
    insert into public.proof_reminders (organisation_id, project_id, proof_package_id, artwork_version_id, kind, step, review_date, outcome, recipients)
    values (v.organisation_id, v.project_id, v.proof_package_id, v.id, 'scheduled', v_due, v.requested_review_date,
            case when v_n = 0 then 'skipped_no_recipients' else 'sent' end, v_n)
    on conflict do nothing
    returning id into v_id;
    continue when v_id is null;
    if v_n = 0 then v_skipped := v_skipped + 1; continue; end if;

    perform private.send_reminder(v_id, v.id, v_today - v.requested_review_date);
    v_sent := v_sent + 1;
    perform private.log_activity('proof.reminder_sent', 'artwork_versions', v.id::text, v.organisation_id, v.project_id,
      jsonb_build_object('step', v_due, 'recipients', v_n, 'kind', 'scheduled'), false);
  end loop;
  return jsonb_build_object('sent', v_sent, 'skipped', v_skipped, 'outside_hours', false);
end;
$$;
revoke execute on function public.run_review_reminders(timestamptz) from public, anon, authenticated;
grant execute on function public.run_review_reminders(timestamptz) to service_role;

-- -----------------------------------------------------------------------------
-- Red Cherry controls.
-- -----------------------------------------------------------------------------
create or replace function private.clean_steps(p_steps integer[])
returns smallint[]
language plpgsql immutable
set search_path = ''
as $$
declare v smallint[];
begin
  select array_agg(distinct s order by s)::smallint[] into v from unnest(p_steps) s;
  if v is null or cardinality(v) not between 1 and 3 or 0 > any (v) or 30 < any (v) then
    raise exception 'invalid_reminder_steps' using errcode = '22023',
      hint = 'Between one and three steps, each 0 to 30 days after the review date.';
  end if;
  return v;
end;
$$;

create or replace function public.set_organisation_reminders(p_organisation_id uuid, p_enabled boolean, p_steps integer[])
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) or not (select private.session_ok()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.organisations set reminders_enabled = coalesce(p_enabled, true), reminder_steps = private.clean_steps(p_steps)
   where id = p_organisation_id;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.log_activity('reminders.defaults_changed', 'organisations', p_organisation_id::text, p_organisation_id, null,
    jsonb_build_object('enabled', coalesce(p_enabled, true), 'steps', private.clean_steps(p_steps)), false);
end;
$$;
revoke execute on function public.set_organisation_reminders(uuid, boolean, integer[]) from public, anon;
grant execute on function public.set_organisation_reminders(uuid, boolean, integer[]) to authenticated;

-- p_steps null = use the organisation's default steps.
create or replace function public.set_proof_reminders(p_package_id uuid, p_paused boolean, p_steps integer[] default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_pkg public.proof_packages;
begin
  if not (select private.is_admin()) or not (select private.session_ok()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.proof_packages
     set reminders_paused = coalesce(p_paused, false),
         reminder_steps = case when p_steps is null then null else private.clean_steps(p_steps) end
   where id = p_package_id
  returning * into v_pkg;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.log_activity('reminders.proof_changed', 'proof_packages', p_package_id::text, v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('paused', v_pkg.reminders_paused, 'steps', v_pkg.reminder_steps), false);
end;
$$;
revoke execute on function public.set_proof_reminders(uuid, boolean, integer[]) from public, anon;
grant execute on function public.set_proof_reminders(uuid, boolean, integer[]) to authenticated;

-- A reminder sent now by Red Cherry (allowed even while scheduled reminders are paused).
create or replace function public.send_review_reminder_now(p_package_id uuid)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pkg public.proof_packages; v_ver public.artwork_versions; v_block text; v_n integer; v_id uuid;
  v_today date := (now() at time zone 'Pacific/Auckland')::date;
begin
  if not (select private.is_admin()) or not (select private.session_ok()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_pkg from public.proof_packages where id = p_package_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_ver from public.artwork_versions where id = v_pkg.current_version_id;
  v_block := private.reminder_block(v_ver.id, false);
  if v_block is not null then raise exception '%', v_block using errcode = 'P0001'; end if;
  if exists (select 1 from public.proof_reminders where artwork_version_id = v_ver.id and kind = 'manual'
                                                    and created_at > now() - interval '1 hour') then
    raise exception 'reminder_recently_sent' using errcode = 'P0001';
  end if;
  select count(*) into v_n from private.reminder_recipients(v_ver.id);
  if v_n = 0 then raise exception 'no_recipients' using errcode = 'P0001'; end if;
  insert into public.proof_reminders (organisation_id, project_id, proof_package_id, artwork_version_id, kind, review_date, outcome, recipients, created_by)
  values (v_pkg.organisation_id, v_pkg.project_id, v_pkg.id, v_ver.id, 'manual', v_ver.requested_review_date, 'sent', v_n, auth.uid())
  returning id into v_id;
  perform private.send_reminder(v_id, v_ver.id, greatest(0, v_today - coalesce(v_ver.requested_review_date, v_today)));
  perform private.log_activity('proof.reminder_sent', 'artwork_versions', v_ver.id::text, v_pkg.organisation_id, v_pkg.project_id,
    jsonb_build_object('recipients', v_n, 'kind', 'manual'), false);
  return v_n;
end;
$$;
revoke execute on function public.send_review_reminder_now(uuid) from public, anon;
grant execute on function public.send_review_reminder_now(uuid) to authenticated;

-- Hourly, at seven minutes past (sends only 09:00–17:59 New Zealand time).
create extension if not exists pg_cron;
select cron.schedule('review-reminders-hourly', '7 * * * *', $$select public.run_review_reminders()$$);
