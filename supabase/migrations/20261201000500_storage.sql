-- =============================================================================
-- Migration 005: private storage buckets
--
--   quarantine    — every client upload lands here first. Clients may write
--                   ONLY an object that matches a pending project_files row
--                   they registered. Nobody but the server worker reads it.
--   project-files — released (scanned clean) files and Red Cherry proofs.
--                   No direct client access: the server authorises each
--                   download against project_files RLS and then issues a
--                   short-lived signed URL with Content-Disposition: attachment.
--
-- Both buckets are private and capped at 100 MB per object (confirmed
-- requirement). The project-level limit in config.toml / the hosted dashboard
-- must be at least 100 MB as well.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('quarantine', 'quarantine', false, 104857600, null),
  ('project-files', 'project-files', false, 104857600, null)
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit;

-- Path convention:  <organisation_id>/<project_files.id>/<sanitised filename>
create or replace function private.can_upload_quarantine_object(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.session_ok() and exists (
    select 1 from public.project_files f
    where f.bucket = 'quarantine'
      and f.object_path = p_name
      and f.uploaded_by = auth.uid()
      and f.status = 'pending_upload'
      and f.organisation_id::text = split_part(p_name, '/', 1)
      and f.id::text = split_part(p_name, '/', 2)
      and private.is_org_member(f.organisation_id)
  );
$$;
revoke execute on function private.can_upload_quarantine_object(text) from public, anon;
grant execute on function private.can_upload_quarantine_object(text) to authenticated;

-- Clients: create (and, for resumable uploads, continue) their own pending
-- quarantine object. No SELECT, so upsert/overwrite of other objects and any
-- listing is impossible.
create policy "quarantine: register own pending upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'quarantine' and private.can_upload_quarantine_object(name));

-- Administrators upload proofs / deliverables directly into project-files
-- (they are scanned by the same worker before status becomes 'available').
create policy "project-files: admin upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and private.is_admin());

-- Administrators may read objects (e.g. to verify uploads). Clients never read
-- storage directly — downloads use server-issued signed URLs.
create policy "project-files: admin read"
  on storage.objects for select to authenticated
  using (bucket_id in ('project-files', 'quarantine') and private.is_admin());
