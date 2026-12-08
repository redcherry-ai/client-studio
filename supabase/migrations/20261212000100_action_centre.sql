-- Enhancement E4a — Action Centre. Items come from live business records (no
-- separate task list); this table only remembers which items each Red Cherry
-- administrator has SEEN. Seeing an item never completes it.
create table public.admin_action_reads (
  admin_id   uuid not null default auth.uid() references public.profiles (id),
  item_key   text not null check (item_key ~ '^[a-z_]{2,30}:[A-Za-z0-9_-]{1,64}$'),
  seen_at    timestamptz not null default now(),
  primary key (admin_id, item_key)
);
alter table public.admin_action_reads enable row level security;
alter table public.admin_action_reads force row level security;
grant select on public.admin_action_reads to authenticated;
grant all on public.admin_action_reads to service_role;
create policy admin_action_reads_select on public.admin_action_reads for select to authenticated
  using (admin_id = (select auth.uid()) and (select private.is_admin()));

/** Marks the given items as seen (now) for the calling administrator. */
create or replace function public.mark_actions_seen(p_keys text[])
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare v_n integer;
begin
  if not private.is_admin() or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if coalesce(array_length(p_keys, 1), 0) > 500 then raise exception 'too_many_items' using errcode = '22023'; end if;
  insert into public.admin_action_reads (admin_id, item_key, seen_at)
  select auth.uid(), k, now() from unnest(coalesce(p_keys, '{}')) k
  on conflict (admin_id, item_key) do update set seen_at = excluded.seen_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke execute on function public.mark_actions_seen(text[]) from public, anon;
grant execute on function public.mark_actions_seen(text[]) to authenticated;
