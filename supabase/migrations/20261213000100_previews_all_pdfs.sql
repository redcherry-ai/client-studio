-- Page previews for EVERY released PDF, not only proofs, so any PDF icon in the
-- portal can open a quick preview. Additive: only the worker's queue query
-- changes. Previews stay private and follow the file's own visibility (RLS on
-- file_previews / file_preview_pages checks project_files as the caller).

/** Worker: queue released PDFs that have no preview yet, then claim a batch. */
create or replace function public.claim_files_for_preview(p_limit integer default 3)
returns table (file_id uuid, organisation_id uuid, object_path text, original_filename text)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into public.file_previews (file_id, organisation_id)
  select f.id, f.organisation_id from public.project_files f
   where f.status = 'available' and f.scan_status = 'clean' and f.bucket = 'project-files'
     and f.deleted_at is null and lower(f.original_filename) like '%.pdf'
     and not exists (select 1 from public.file_previews p where p.file_id = f.id)
  on conflict do nothing;

  return query
  update public.file_previews p
     set status = 'processing', attempts = p.attempts + 1, claimed_at = now(), updated_at = now()
    from public.project_files f
   where p.file_id = f.id
     and p.file_id in (select q.file_id from public.file_previews q
                        where (q.status = 'pending' or (q.status = 'processing' and q.claimed_at < now() - interval '15 minutes'))
                          and q.attempts < 3
                        order by q.updated_at
                        limit greatest(1, least(coalesce(p_limit, 3), 20))
                        for update skip locked)
  returning p.file_id, p.organisation_id, f.object_path, f.original_filename;
end;
$$;

revoke execute on function public.claim_files_for_preview(integer) from public, anon, authenticated;
grant execute on function public.claim_files_for_preview(integer) to service_role;
