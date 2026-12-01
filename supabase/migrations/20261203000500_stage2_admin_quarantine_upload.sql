-- =============================================================================
-- Migration 013 — administrators upload through quarantine as well
-- Stage 2 removed direct admin writes to the released bucket (everything is
-- scanned). The Stage 1 quarantine policy only allowed organisation members,
-- so administrators — who are not members — could not upload. Allow an active
-- administrator to write the exact pending slot THEY registered.
-- =============================================================================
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
      and (private.is_org_member(f.organisation_id) or private.is_admin())
  );
$$;
