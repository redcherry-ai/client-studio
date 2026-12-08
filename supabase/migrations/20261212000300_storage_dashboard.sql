-- =============================================================================
-- Migration 039 — storage dashboard and warnings (Enhancement E4c)
--
-- Figures come from the storage service's own object table (storage.objects,
-- the size actually stored), matched to the portal's file records. Each stored
-- object is counted once, however many requests, versions or Brand Hub entries
-- refer to it. A daily snapshot (pg_cron) keeps history and raises the 70 / 85 /
-- 95 % warnings, each one emailed once until usage falls back below it.
-- Nothing is ever deleted automatically: cleanup candidates are read-only, and
-- anything that is approval evidence or a delivered final file is never listed.
-- =============================================================================

alter table public.app_settings
  add column storage_allowance_bytes bigint not null default 107374182400   -- 100 GB (Supabase Pro includes 100 GB)
    check (storage_allowance_bytes between 1 and 109951162777600);   -- the portal accepts 1 GB – 100 TB

-- Daily history (one row per New Zealand day).
create table public.storage_snapshots (
  taken_on         date primary key,
  measured_at      timestamptz not null default now(),
  total_bytes      bigint not null check (total_bytes >= 0),
  object_count     integer not null check (object_count >= 0),
  allowance_bytes  bigint not null check (allowance_bytes > 0),
  by_category      jsonb not null default '{}'::jsonb,
  by_organisation  jsonb not null default '{}'::jsonb
);
alter table public.storage_snapshots enable row level security;
alter table public.storage_snapshots force row level security;
grant select on public.storage_snapshots to authenticated;
grant all on public.storage_snapshots to service_role;
create policy storage_snapshots_admin_read on public.storage_snapshots for select to authenticated using ((select private.is_admin()));

-- Warnings that are currently raised. A row exists while usage is at or above
-- the threshold; it is removed when usage falls below, so a later rise warns again.
create table public.storage_alerts (
  threshold        smallint primary key check (threshold in (70, 85, 95)),
  id               uuid not null default gen_random_uuid(),   -- a new id each time the warning is raised
  raised_at        timestamptz not null default now(),
  usage_bytes      bigint not null,
  allowance_bytes  bigint not null
);
alter table public.storage_alerts enable row level security;
alter table public.storage_alerts force row level security;
grant select on public.storage_alerts to authenticated;
grant all on public.storage_alerts to service_role;
create policy storage_alerts_admin_read on public.storage_alerts for select to authenticated using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- One row per stored object, with what it belongs to.
-- -----------------------------------------------------------------------------
create or replace function private.storage_objects_detail()
returns table (
  bucket text, object_path text, bytes bigint, stored_at timestamptz,
  file_id uuid, organisation_id uuid, project_id uuid, category text, file_status text
)
language sql stable security definer
set search_path = ''
as $$
  select o.bucket_id, o.name,
         coalesce((o.metadata->>'size')::bigint, 0),
         o.created_at,
         coalesce(f.id, pf.id),
         coalesce(f.organisation_id, pf.organisation_id),
         coalesce(f.project_id, pf.project_id),
         case when f.id is not null then f.category::text
              when pp.file_id is not null then 'preview'
              else 'unlinked' end,
         f.status::text
  from storage.objects o
  left join public.project_files f on f.bucket = o.bucket_id and f.object_path = o.name
  left join public.file_preview_pages pp on f.id is null and pp.object_path = o.name
  left join public.project_files pf on pf.id = pp.file_id
  where o.bucket_id in ('quarantine', 'project-files');
$$;
revoke execute on function private.storage_objects_detail() from public, anon, authenticated;

-- Files that must never be offered for deletion.
create or replace function private.storage_protected(p_file_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select p_file_id is not null and (
       exists (select 1 from public.artwork_approval_files x where x.file_id = p_file_id)
    or exists (select 1 from public.artwork_approvals x where x.evidence_file_id = p_file_id)
    or exists (select 1 from public.artwork_version_files x where x.file_id = p_file_id)
    or exists (select 1 from public.artwork_versions x where x.file_id = p_file_id)
    or exists (select 1 from public.package_final_files x where x.file_id = p_file_id)
    or exists (select 1 from public.brand_asset_versions x where x.file_id = p_file_id));
$$;
revoke execute on function private.storage_protected(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Administrator dashboard figures.
-- -----------------------------------------------------------------------------
create or replace function public.admin_storage_usage()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not (select private.is_admin()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  with d as (select * from private.storage_objects_detail())
  select jsonb_build_object(
    'measured_at', now(),
    'source', 'storage.objects',
    'total_bytes', coalesce((select sum(bytes) from d), 0),
    'object_count', (select count(*) from d),
    'allowance_bytes', (select storage_allowance_bytes from public.app_settings where id),
    'recorded_bytes', coalesce((select sum(size_bytes) from public.project_files where status <> 'deleted' and status <> 'pending_upload'), 0),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'bytes', b, 'objects', n) order by b desc)
                             from (select category, sum(bytes) b, count(*) n from d group by category) c), '[]'::jsonb),
    'by_organisation', coalesce((select jsonb_agg(jsonb_build_object('organisation_id', x.organisation_id, 'name', o.name, 'bytes', x.b, 'objects', x.n) order by x.b desc)
                             from (select organisation_id, sum(bytes) b, count(*) n from d group by organisation_id) x
                             left join public.organisations o on o.id = x.organisation_id), '[]'::jsonb),
    'by_project', coalesce((select jsonb_agg(jsonb_build_object('project_id', x.project_id, 'name', p.title, 'organisation', o.name, 'bytes', x.b, 'objects', x.n) order by x.b desc)
                             from (select project_id, sum(bytes) b, count(*) n from d where project_id is not null group by project_id
                                   order by sum(bytes) desc limit 50) x
                             join public.projects p on p.id = x.project_id
                             join public.organisations o on o.id = p.organisation_id), '[]'::jsonb),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('threshold', threshold, 'raised_at', raised_at) order by threshold)
                        from public.storage_alerts), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('day', taken_on, 'bytes', total_bytes) order by taken_on)
                         from (select * from public.storage_snapshots order by taken_on desc limit 30) s), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
revoke execute on function public.admin_storage_usage() from public, anon;
grant execute on function public.admin_storage_usage() to authenticated;

-- Read-only list of things an administrator might choose to remove by hand.
create or replace function public.storage_cleanup_candidates()
returns table (reason text, bucket text, object_path text, bytes bigint, since timestamptz,
               file_id uuid, organisation_id uuid, organisation_name text, filename text)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) then raise exception 'not_authorised' using errcode = '42501'; end if;
  return query
  -- Stored bytes with no portal record (e.g. an upload that never registered).
  select 'unlinked'::text, d.bucket, d.object_path, d.bytes, d.stored_at, null::uuid, null::uuid, null::text, null::text
    from private.storage_objects_detail() d
   where d.category = 'unlinked' and d.stored_at < now() - interval '1 day'
  union all
  -- Uploads started but never finished.
  select 'abandoned_upload', f.bucket, f.object_path, f.size_bytes, f.created_at, f.id, f.organisation_id, o.name, f.original_filename
    from public.project_files f join public.organisations o on o.id = f.organisation_id
   where f.status = 'pending_upload' and f.created_at < now() - interval '1 day'
     and not private.storage_protected(f.id)
  union all
  -- Files rejected by the virus scan or refused, still holding bytes.
  select 'rejected_upload', f.bucket, f.object_path, d.bytes, f.created_at, f.id, f.organisation_id, o.name, f.original_filename
    from public.project_files f
    join private.storage_objects_detail() d on d.file_id = f.id and d.category <> 'preview'
    join public.organisations o on o.id = f.organisation_id
   where f.status in ('rejected', 'deleted') and not private.storage_protected(f.id)
  order by 4 desc nulls last;
end;
$$;
revoke execute on function public.storage_cleanup_candidates() from public, anon;
grant execute on function public.storage_cleanup_candidates() to authenticated;

create or replace function public.set_storage_allowance(p_bytes bigint)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not (select private.is_admin()) or not (select private.session_ok()) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  if p_bytes is null or p_bytes < 1073741824 or p_bytes > 109951162777600 then
    raise exception 'invalid_allowance' using errcode = '22023';
  end if;
  update public.app_settings set storage_allowance_bytes = p_bytes, updated_at = now(), updated_by = auth.uid() where id;
  perform private.log_activity('storage.allowance_changed', 'app_settings', null, null, null,
                               jsonb_build_object('bytes', p_bytes), false);
end;
$$;
revoke execute on function public.set_storage_allowance(bigint) from public, anon;
grant execute on function public.set_storage_allowance(bigint) to authenticated;

-- -----------------------------------------------------------------------------
-- Daily snapshot + warnings (pg_cron; also callable by the service role).
-- -----------------------------------------------------------------------------
create or replace function public.take_storage_snapshot()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_total bigint; v_count integer; v_allow bigint; v_pct numeric;
  v_day date := (now() at time zone 'Pacific/Auckland')::date;
  v_t smallint; v_raised smallint[] := '{}';
begin
  select coalesce(sum(bytes), 0), count(*) into v_total, v_count from private.storage_objects_detail();
  select storage_allowance_bytes into v_allow from public.app_settings where id;
  v_pct := v_total * 100.0 / v_allow;

  insert into public.storage_snapshots (taken_on, measured_at, total_bytes, object_count, allowance_bytes, by_category, by_organisation)
  select v_day, now(), v_total, v_count, v_allow,
         coalesce((select jsonb_object_agg(category, b) from (select category, sum(bytes) b from private.storage_objects_detail() group by category) c), '{}'),
         coalesce((select jsonb_object_agg(coalesce(organisation_id::text, 'none'), b) from (select organisation_id, sum(bytes) b from private.storage_objects_detail() group by organisation_id) c), '{}')
  on conflict (taken_on) do update
    set measured_at = excluded.measured_at, total_bytes = excluded.total_bytes, object_count = excluded.object_count,
        allowance_bytes = excluded.allowance_bytes, by_category = excluded.by_category, by_organisation = excluded.by_organisation;

  -- Clear warnings that no longer apply, so a later rise warns again.
  delete from public.storage_alerts where v_pct < threshold;

  foreach v_t in array array[70, 85, 95]::smallint[] loop
    if v_pct >= v_t then
      insert into public.storage_alerts (threshold, usage_bytes, allowance_bytes)
      values (v_t, v_total, v_allow)
      on conflict (threshold) do nothing;
      if found then v_raised := v_raised || v_t; end if;
    end if;
  end loop;

  if array_length(v_raised, 1) > 0 then
    -- One email for the highest newly crossed threshold.
    v_t := v_raised[array_length(v_raised, 1)];
    perform private.log_activity('storage.threshold_reached', 'storage', null, null, null,
      jsonb_build_object('threshold', v_t, 'bytes', v_total, 'allowance', v_allow), false);
    perform private.notify_admins('storage.threshold_reached', 'admin_storage_warning', null, null,
      jsonb_build_object('threshold', v_t, 'used_bytes', v_total, 'allowance_bytes', v_allow,
                         'percent', round(v_pct, 1)),
      'storage:' || v_t || ':' || (select id::text from public.storage_alerts where threshold = v_t));
  end if;

  return jsonb_build_object('day', v_day, 'total_bytes', v_total, 'percent', round(v_pct, 1), 'raised', to_jsonb(v_raised));
end;
$$;
revoke execute on function public.take_storage_snapshot() from public, anon, authenticated;
grant execute on function public.take_storage_snapshot() to service_role;

-- Daily at 02:15 New Zealand standard time (14:15 UTC; 03:15 during daylight saving).
create extension if not exists pg_cron;
select cron.schedule('storage-daily-snapshot', '15 14 * * *', $$select public.take_storage_snapshot()$$);
