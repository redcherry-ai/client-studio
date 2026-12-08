-- Enhancement E3e — approval certificates. The PDF is generated on demand from
-- the immutable approval record; nothing new is stored except the audit entry.

/** Records that the caller downloaded a certificate. Refuses records the caller cannot see. */
create or replace function public.record_certificate_download(p_approval_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_a public.artwork_approvals;
begin
  if auth.uid() is null or not private.session_ok() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_a from public.artwork_approvals where id = p_approval_id;
  if not found or not (private.is_admin() or private.can_access_project(v_a.project_id)) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.log_activity('approval.certificate_downloaded', 'artwork_approvals', v_a.id::text, v_a.organisation_id, v_a.project_id,
    jsonb_build_object('approval_type', v_a.approval_type, 'version_number', v_a.version_number, 'proof_package_id', v_a.proof_package_id), false);
end;
$$;
revoke execute on function public.record_certificate_download(uuid) from public, anon;
grant execute on function public.record_certificate_download(uuid) to authenticated;
