-- Previews for image and design files too: AI, EPS, SVG, GIF, TIFF, BMP,
-- HEIC/HEIF and PSD join PDF in the worker's queue. The worker converts each to
-- a PNG with the converter matching the file's verified signature (poppler,
-- Ghostscript -dSAFER, rsvg-convert or ImageMagick); anything it cannot read is
-- recorded as 'unsupported'. Additive: only the queue query changes, and the
-- extension list mirrors RENDERED_EXTENSIONS in src/lib/scanning/previews.ts.

/** Worker: queue released PDFs and image/design files that have no preview yet, then claim a batch. */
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
     and f.deleted_at is null and lower(substring(f.original_filename from '\.([A-Za-z0-9]+)$')) in
         ('pdf','ai','eps','svg','gif','tif','tiff','bmp','heic','heif','psd')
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
