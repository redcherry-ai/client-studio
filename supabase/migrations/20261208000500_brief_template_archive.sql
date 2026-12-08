-- Enhancement E2b — archive / restore a briefing template. Archived templates
-- are no longer offered for new requests; requests that used them keep their
-- frozen questions and answers. Restoring returns to "published" only if a
-- published version exists, otherwise to "draft".
create or replace function public.set_brief_template_archived(p_template_id uuid, p_archived boolean)
returns public.brief_templates
language plpgsql security definer
set search_path = ''
as $$
declare v_t public.brief_templates;
begin
  if not private.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_t from public.brief_templates where id = p_template_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_archived and v_t.is_fallback then raise exception 'fallback_template_required' using errcode = 'P0001'; end if;
  update public.brief_templates
     set status = case when p_archived then 'archived'::public.brief_template_status
                       when current_version_id is not null then 'published'::public.brief_template_status
                       else 'draft'::public.brief_template_status end
   where id = v_t.id returning * into v_t;
  perform private.log_activity(case when p_archived then 'brief_template.archived' else 'brief_template.restored' end,
    'brief_templates', v_t.id::text, null, null, jsonb_build_object('name', v_t.name));
  return v_t;
end;
$$;
revoke execute on function public.set_brief_template_archived(uuid, boolean) from public, anon;
grant execute on function public.set_brief_template_archived(uuid, boolean) to authenticated;
