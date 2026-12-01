-- =============================================================================
-- Migration 012 — discussion message attachments
-- Files are uploaded through create_upload_slot (category message_attachment,
-- scanned like everything else) and then linked to the message here. Only the
-- message's author may link, only their own uploads, only on the same project.
-- =============================================================================
create or replace function public.post_project_message(
  p_project_id uuid, p_body text, p_idempotency_key uuid, p_attachment_ids uuid[] default '{}'
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_project public.projects;
  v_id uuid;
begin
  if not private.can_access_project(p_project_id) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if char_length(coalesce(trim(p_body), '')) < 1 and coalesce(array_length(p_attachment_ids, 1), 0) = 0 then
    raise exception 'message_required' using errcode = 'P0001';
  end if;
  select id into v_id from public.project_messages where idempotency_key = p_idempotency_key;
  if found then return v_id; end if;  -- idempotent retry
  select * into v_project from public.projects where id = p_project_id;
  if exists (select 1 from unnest(coalesce(p_attachment_ids, '{}')) a(id)
              where not exists (select 1 from public.project_files f
                                 where f.id = a.id and f.project_id = p_project_id and f.uploaded_by = auth.uid()
                                   and f.category = 'message_attachment' and f.message_id is null and f.status <> 'deleted')) then
    raise exception 'attachment_not_allowed' using errcode = '42501';
  end if;
  insert into public.project_messages (organisation_id, project_id, author_id, body, idempotency_key)
  values (v_project.organisation_id, p_project_id, auth.uid(), coalesce(nullif(trim(p_body), ''), '(attachment)'), p_idempotency_key)
  returning id into v_id;
  update public.project_files set message_id = v_id where id = any (p_attachment_ids);
  return v_id;
end;
$$;
revoke execute on function public.post_project_message(uuid, text, uuid, uuid[]) from public, anon;
grant execute on function public.post_project_message(uuid, text, uuid, uuid[]) to authenticated;
