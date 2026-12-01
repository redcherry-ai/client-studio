-- Stage 3 — Milestone 6 follow-up: feedback on an approved version is settled
-- and cannot be reopened (found while reviewing the screens).

create or replace function private.guard_reopen_after_approval()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'resolved' and new.status in ('acknowledged', 'in_progress')
     and exists (select 1 from public.artwork_versions where id = new.artwork_version_id and review_status = 'approved') then
    raise exception 'version_approved' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger no_reopen_after_approval before update of status on public.artwork_feedback
  for each row execute function private.guard_reopen_after_approval();
