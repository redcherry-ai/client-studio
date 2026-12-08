-- Enhancement E2a — Brand Hub integration with existing records.
--  * The frozen snapshot of a submitted job request now lists the exact Brand Hub
--    asset versions it referenced (so a later replacement never changes history).
--  * Downloads of Brand Hub files are audited like every other download.
-- Both functions are their previous definitions with only these additions.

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
    'captured_at', now())
  from public.job_requests j where j.id = p_request;
$$;

create or replace function public.record_file_download(p_file_id uuid)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare v_file public.project_files;
begin
  select * into v_file from public.project_files where id = p_file_id;
  if not found or v_file.status <> 'available' or v_file.scan_status <> 'clean' then return false; end if;
  if not (private.is_admin()
          or (v_file.client_visible and (
                (v_file.project_id is not null and private.can_access_project(v_file.project_id))
             or (v_file.project_id is null and v_file.job_request_id is not null and private.can_access_job_request(v_file.job_request_id))))
          or (v_file.brand_profile_id is not null and private.can_view_brand(v_file.brand_profile_id))
          or exists (select 1 from public.brand_asset_versions v join public.brand_assets a on a.id = v.asset_id
                      where v.file_id = v_file.id and private.can_view_brand(a.brand_profile_id))
          or exists (select 1 from public.brand_asset_versions v join public.project_brand_asset_references r on r.asset_version_id = v.id
                      where v.file_id = v_file.id
                        and ((r.project_id is not null and private.can_access_project(r.project_id))
                             or (r.job_request_id is not null and private.can_access_job_request(r.job_request_id))))) then
    return false;
  end if;
  perform private.log_activity('file.downloaded', 'project_files', v_file.id::text, v_file.organisation_id, v_file.project_id,
    jsonb_build_object('filename', v_file.original_filename));
  return true;
end;
$$;
