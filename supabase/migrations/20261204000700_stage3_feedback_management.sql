-- Stage 3 — Milestone 4: Red Cherry manages feedback and revisions.
--
-- Administrators move feedback (and individual website items) through
--   submitted → acknowledged → in progress → resolved   (resolved can be reopened)
-- Superseded is set only by publishing a newer version and is final.
-- Every change is audited (client-visible, so the client can see progress;
-- no email is sent for status changes).
-- When every change request on the CURRENT version is resolved without a new
-- version, the proof returns to "awaiting client review" (so the client can
-- approve it — Milestone 5 blocks approval while a change request is open).

create or replace function private.reopen_review_if_settled(p_version uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_ver public.artwork_versions;
begin
  select * into v_ver from public.artwork_versions where id = p_version;
  if v_ver.status = 'published' and v_ver.review_status = 'changes_requested'
     and not exists (select 1 from public.artwork_feedback
                      where artwork_version_id = p_version and kind = 'change_request'
                        and status in ('submitted', 'acknowledged', 'in_progress')) then
    update public.artwork_versions set review_status = 'awaiting_review' where id = p_version;
    update public.proof_packages set status = 'awaiting_client_review'
     where id = v_ver.proof_package_id and current_version_id = p_version and status = 'changes_requested';
  end if;
end;
$$;
revoke execute on function private.reopen_review_if_settled(uuid) from public, anon, authenticated;

create or replace function private.valid_feedback_transition(p_from public.feedback_status, p_to public.feedback_status)
returns boolean
language sql immutable
set search_path = ''
as $$
  select p_from <> 'superseded' and p_to <> 'superseded' and p_from <> p_to
     and (p_to <> 'submitted')
     and not (p_from = 'resolved' and p_to = 'acknowledged');
$$;

create or replace function public.set_feedback_status(p_feedback_id uuid, p_status public.feedback_status)
returns public.artwork_feedback
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fb public.artwork_feedback;
  v_old public.feedback_status;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_fb from public.artwork_feedback where id = p_feedback_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_old := v_fb.status;
  if v_old = p_status then return v_fb; end if;   -- idempotent
  if not private.valid_feedback_transition(v_old, p_status) then
    raise exception 'invalid_feedback_transition' using errcode = 'P0001';
  end if;
  -- Reopening a change request on an older version makes no sense: the newer version replaced it.
  if v_old = 'resolved' and exists (select 1 from public.artwork_versions where id = v_fb.artwork_version_id and status <> 'published') then
    raise exception 'version_superseded' using errcode = 'P0001';
  end if;

  update public.artwork_feedback set status = p_status, status_changed_at = now(), status_changed_by = auth.uid()
   where id = v_fb.id returning * into v_fb;
  -- Resolving the whole submission resolves its open items too.
  if p_status = 'resolved' then
    update public.artwork_feedback_items set status = 'resolved', status_changed_at = now(), status_changed_by = auth.uid()
     where feedback_id = v_fb.id and status in ('submitted', 'acknowledged', 'in_progress');
  end if;

  if v_fb.kind = 'change_request' then
    if p_status = 'resolved' then
      perform private.reopen_review_if_settled(v_fb.artwork_version_id);
    elsif v_old = 'resolved' then
      -- Reopened: the current version needs changes again.
      update public.artwork_versions set review_status = 'changes_requested' where id = v_fb.artwork_version_id and status = 'published' and review_status <> 'approved';
      update public.proof_packages set status = 'changes_requested'
       where id = v_fb.proof_package_id and current_version_id = v_fb.artwork_version_id and status = 'awaiting_client_review';
    end if;
  end if;

  perform private.log_activity('feedback.status_changed', 'artwork_feedback', v_fb.id::text, v_fb.organisation_id, v_fb.project_id,
    jsonb_build_object('from', v_old, 'to', p_status, 'proof_package_id', v_fb.proof_package_id,
                       'package_title', (select title from public.proof_packages where id = v_fb.proof_package_id)), true);
  return v_fb;
end;
$$;

create or replace function public.set_feedback_item_status(p_item_id uuid, p_status public.feedback_status)
returns public.artwork_feedback_items
language plpgsql security definer
set search_path = ''
as $$
declare
  v_item public.artwork_feedback_items;
  v_fb public.artwork_feedback;
  v_old public.feedback_status;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_item from public.artwork_feedback_items where id = p_item_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into v_fb from public.artwork_feedback where id = v_item.feedback_id for update;
  v_old := v_item.status;
  if v_old = p_status then return v_item; end if;
  if v_fb.status = 'superseded' or not private.valid_feedback_transition(v_old, p_status) then
    raise exception 'invalid_feedback_transition' using errcode = 'P0001';
  end if;
  update public.artwork_feedback_items set status = p_status, status_changed_at = now(), status_changed_by = auth.uid()
   where id = v_item.id returning * into v_item;

  -- The submission follows its items: all resolved → resolved; any work → in progress.
  if not exists (select 1 from public.artwork_feedback_items where feedback_id = v_fb.id and status <> 'resolved') then
    perform public.set_feedback_status(v_fb.id, 'resolved');
  elsif v_fb.status in ('submitted', 'acknowledged', 'resolved') and p_status = 'in_progress' then
    perform public.set_feedback_status(v_fb.id, 'in_progress');
  elsif v_fb.status = 'submitted' and p_status = 'acknowledged' then
    perform public.set_feedback_status(v_fb.id, 'acknowledged');
  elsif v_fb.status = 'resolved' and p_status <> 'resolved' then
    perform public.set_feedback_status(v_fb.id, 'in_progress');
  end if;

  perform private.log_activity('feedback_item.status_changed', 'artwork_feedback_items', v_item.id::text, v_item.organisation_id, v_fb.project_id,
    jsonb_build_object('from', v_old, 'to', p_status, 'feedback_id', v_fb.id), false);
  return v_item;
end;
$$;

revoke execute on function public.set_feedback_status(uuid, public.feedback_status), public.set_feedback_item_status(uuid, public.feedback_status) from public, anon;
grant execute on function public.set_feedback_status(uuid, public.feedback_status), public.set_feedback_item_status(uuid, public.feedback_status) to authenticated;

-- Fast "unresolved first" listing for the admin feedback area.
create index if not exists artwork_feedback_status_created on public.artwork_feedback (status, created_at);
