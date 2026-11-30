-- =============================================================================
-- Migration 004: grants and row-level security
--
-- Principles
--   * `anon` receives NO table privileges at all.
--   * `authenticated` receives the minimum table/column privileges; RLS then
--     narrows rows. Column grants stop privilege fields (is_admin, token_hash,
--     invited_by …) from ever being written or read through the API.
--   * `service_role` (server-only key) bypasses RLS; it is never shipped to a
--     browser and is used only in narrowly scoped server modules.
-- =============================================================================

-- Helper used by job request / file policies.
create or replace function private.can_access_job_request(p_job_request uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1 from public.job_requests j
    where j.id = p_job_request
      and (
        private.is_org_manager(j.organisation_id)
        or (j.submitted_by = auth.uid() and private.is_org_member(j.organisation_id))
      )
  );
$$;
revoke execute on function private.can_access_job_request(uuid) from public, anon;
grant execute on function private.can_access_job_request(uuid) to authenticated;

alter table public.organisations alter column created_by set default auth.uid();
alter table public.invitations alter column invited_by set default auth.uid();
alter table public.artwork_approval_permissions alter column granted_by set default auth.uid();
alter table public.projects alter column created_by set default auth.uid();
alter table public.organisation_memberships alter column created_by set default auth.uid();
alter table public.project_memberships alter column added_by set default auth.uid();
alter table public.internal_notes alter column author_id set default auth.uid();
alter table public.project_messages alter column author_id set default auth.uid();
alter table public.artwork_feedback alter column author_id set default auth.uid();
alter table public.job_requests alter column submitted_by set default auth.uid();
alter table public.project_files alter column uploaded_by set default auth.uid();
alter table public.artwork_versions alter column created_by set default auth.uid();

-- ---------------------------------------------------------------------------
-- Baseline: remove everything, then grant deliberately.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant usage on sequence public.project_reference_seq to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','organisations','organisation_memberships','invitations','projects','project_memberships',
    'job_requests','project_messages','project_files','artwork_versions','artwork_feedback',
    'artwork_approval_permissions','approval_declarations','artwork_approvals','internal_notes',
    'activity_events','notification_outbox','notification_deliveries'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, status) on public.profiles to authenticated;

create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.is_admin())
  or (is_admin and status = 'active' and (select private.session_ok()))   -- clients can see Red Cherry staff names
  or private.shares_org_with(id)
);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select private.session_ok()))
  with check (id = (select auth.uid()));
create policy profiles_update_admin on public.profiles for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------------
grant select on public.organisations to authenticated;
grant insert (name, slug) on public.organisations to authenticated;
grant update (name, slug, status) on public.organisations to authenticated;

create policy organisations_select on public.organisations for select to authenticated
  using ((select private.is_admin()) or private.is_org_member(id));
create policy organisations_insert on public.organisations for insert to authenticated
  with check ((select private.is_admin()));
create policy organisations_update on public.organisations for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- organisation_memberships (written by admins or accept_invitation())
-- ---------------------------------------------------------------------------
grant select on public.organisation_memberships to authenticated;
grant insert (organisation_id, user_id, role) on public.organisation_memberships to authenticated;
grant update (role, status) on public.organisation_memberships to authenticated;

create policy memberships_select on public.organisation_memberships for select to authenticated using (
  (select private.is_admin())
  or user_id = (select auth.uid())
  or private.is_org_member(organisation_id)
);
create policy memberships_insert on public.organisation_memberships for insert to authenticated
  with check ((select private.is_admin()));
create policy memberships_update on public.organisation_memberships for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- invitations (administrators only; token hashes live in private schema)
-- ---------------------------------------------------------------------------
grant select on public.invitations to authenticated;
grant insert (organisation_id, email, role) on public.invitations to authenticated;
grant update (revoked_at) on public.invitations to authenticated;

create policy invitations_admin_select on public.invitations for select to authenticated
  using ((select private.is_admin()));
create policy invitations_admin_insert on public.invitations for insert to authenticated
  with check ((select private.is_admin()));
create policy invitations_admin_update on public.invitations for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
grant select on public.projects to authenticated;
grant insert (organisation_id, title, description, creative_brief, assigned_admin_id, status, deadline)
  on public.projects to authenticated;
grant update (title, description, creative_brief, assigned_admin_id, status, deadline)
  on public.projects to authenticated;

create policy projects_select on public.projects for select to authenticated
  using (private.can_access_project(id));
create policy projects_admin_insert on public.projects for insert to authenticated
  with check ((select private.is_admin()));
create policy projects_admin_update on public.projects for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- project_memberships
-- ---------------------------------------------------------------------------
grant select on public.project_memberships to authenticated;
grant insert (project_id, organisation_id, user_id) on public.project_memberships to authenticated;
grant delete on public.project_memberships to authenticated;

create policy project_memberships_select on public.project_memberships for select to authenticated using (
  (select private.is_admin())
  or user_id = (select auth.uid())
  or private.is_org_manager(organisation_id)
);
create policy project_memberships_admin_insert on public.project_memberships for insert to authenticated
  with check ((select private.is_admin()));
create policy project_memberships_admin_delete on public.project_memberships for delete to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- job_requests — client managers create and edit their own drafts
-- (submission workflow + notification is a Stage 2 function)
-- ---------------------------------------------------------------------------
grant select on public.job_requests to authenticated;
grant insert (organisation_id, title, work_type, description, deliverables, preferred_deadline, idempotency_key)
  on public.job_requests to authenticated;
grant update (title, work_type, description, deliverables, preferred_deadline, status, project_id)
  on public.job_requests to authenticated;
grant delete on public.job_requests to authenticated;

-- Evaluated on the row's own columns (not via a lookup by id) so that the
-- row is visible to INSERT ... RETURNING in the same statement.
create policy job_requests_select on public.job_requests for select to authenticated using (
  (select private.is_admin())
  or private.is_org_manager(organisation_id)
  or (submitted_by = (select auth.uid()) and private.is_org_member(organisation_id))
);
create policy job_requests_client_insert on public.job_requests for insert to authenticated with check (
  private.is_org_manager(organisation_id)
  and submitted_by = (select auth.uid())
  and status = 'draft' and submitted_at is null and project_id is null
);
create policy job_requests_client_update on public.job_requests for update to authenticated
  using (submitted_by = (select auth.uid()) and status = 'draft' and private.is_org_manager(organisation_id))
  with check (submitted_by = (select auth.uid()) and status = 'draft' and project_id is null
              and private.is_org_manager(organisation_id));
create policy job_requests_admin_update on public.job_requests for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy job_requests_client_delete_draft on public.job_requests for delete to authenticated
  using (submitted_by = (select auth.uid()) and status = 'draft' and private.is_org_manager(organisation_id));

-- ---------------------------------------------------------------------------
-- project_messages (Project Discussion)
-- ---------------------------------------------------------------------------
grant select on public.project_messages to authenticated;
grant insert (organisation_id, project_id, body, idempotency_key) on public.project_messages to authenticated;

create policy project_messages_select on public.project_messages for select to authenticated
  using (private.can_access_project(project_id));
create policy project_messages_insert on public.project_messages for insert to authenticated with check (
  author_id = (select auth.uid()) and private.can_access_project(project_id)
);

-- ---------------------------------------------------------------------------
-- project_files — metadata. Clients may only register uploads into the
-- quarantine bucket; release (status/scan) is performed by the server worker.
-- ---------------------------------------------------------------------------
grant select on public.project_files to authenticated;
grant insert (id, organisation_id, project_id, job_request_id, message_id, category, bucket, object_path,
              original_filename, mime_type, size_bytes, sha256, client_visible)
  on public.project_files to authenticated;
grant update (client_visible, status, deleted_at) on public.project_files to authenticated;

create policy project_files_select on public.project_files for select to authenticated using (
  (select private.is_admin())
  or (uploaded_by = (select auth.uid()) and status <> 'deleted' and private.is_org_member(organisation_id))
  or (
    client_visible and status = 'available'
    and (
      (project_id is not null and private.can_access_project(project_id))
      or (project_id is null and private.can_access_job_request(job_request_id))
    )
  )
);
create policy project_files_admin_insert on public.project_files for insert to authenticated
  with check ((select private.is_admin()));
create policy project_files_client_insert on public.project_files for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and bucket = 'quarantine'
  and status = 'pending_upload'
  and scan_status = 'pending'
  and client_visible
  and category in ('source', 'request_attachment', 'feedback', 'message_attachment')
  and private.is_org_member(organisation_id)
  and (project_id is null or private.can_access_project(project_id))
  and (job_request_id is null or private.can_access_job_request(job_request_id))
);
create policy project_files_admin_update on public.project_files for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- artwork_versions — clients only see published / superseded proofs
-- ---------------------------------------------------------------------------
grant select on public.artwork_versions to authenticated;
grant insert (organisation_id, project_id, version_number, file_id, notes) on public.artwork_versions to authenticated;
grant update (status, notes, published_at, published_by, superseded_at) on public.artwork_versions to authenticated;

create policy artwork_versions_select on public.artwork_versions for select to authenticated using (
  (select private.is_admin())
  or (status in ('published', 'superseded') and private.can_access_project(project_id))
);
create policy artwork_versions_admin_insert on public.artwork_versions for insert to authenticated
  with check ((select private.is_admin()));
create policy artwork_versions_admin_update on public.artwork_versions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- artwork_feedback — append-only, tied to the current published version
-- ---------------------------------------------------------------------------
grant select on public.artwork_feedback to authenticated;
grant insert (organisation_id, project_id, artwork_version_id, kind, body, attachment_file_id, idempotency_key)
  on public.artwork_feedback to authenticated;

create policy artwork_feedback_select on public.artwork_feedback for select to authenticated
  using (private.can_access_project(project_id));
create policy artwork_feedback_insert on public.artwork_feedback for insert to authenticated with check (
  author_id = (select auth.uid())
  and private.can_access_project(project_id)
  and exists (
    select 1 from public.artwork_versions v
    where v.id = artwork_version_id and v.project_id = artwork_feedback.project_id and v.status = 'published'
  )
  and (
    attachment_file_id is null
    or exists (select 1 from public.project_files f
               where f.id = attachment_file_id and f.uploaded_by = (select auth.uid()))
  )
);

-- ---------------------------------------------------------------------------
-- artwork_approval_permissions — administrators grant / revoke
-- ---------------------------------------------------------------------------
grant select on public.artwork_approval_permissions to authenticated;
grant insert (organisation_id, user_id, project_id) on public.artwork_approval_permissions to authenticated;
grant update (revoked_at, revoke_reason) on public.artwork_approval_permissions to authenticated;

create policy approval_permissions_select on public.artwork_approval_permissions for select to authenticated using (
  (select private.is_admin())
  or (user_id = (select auth.uid()) and private.is_org_member(organisation_id))
  or private.is_org_manager(organisation_id)
);
create policy approval_permissions_admin_insert on public.artwork_approval_permissions for insert to authenticated
  with check ((select private.is_admin()));
create policy approval_permissions_admin_update on public.artwork_approval_permissions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- approval_declarations — readable wording, no writes
-- ---------------------------------------------------------------------------
grant select on public.approval_declarations to authenticated;
create policy approval_declarations_select on public.approval_declarations for select to authenticated
  using ((select private.session_ok()));

-- ---------------------------------------------------------------------------
-- artwork_approvals — readable by project participants; NO write grants.
-- Created exclusively through public.approve_artwork().
-- ---------------------------------------------------------------------------
grant select on public.artwork_approvals to authenticated;
create policy artwork_approvals_select on public.artwork_approvals for select to authenticated
  using (private.can_access_project(project_id));

-- ---------------------------------------------------------------------------
-- internal_notes — administrators only
-- ---------------------------------------------------------------------------
grant select on public.internal_notes to authenticated;
grant insert (organisation_id, project_id, body) on public.internal_notes to authenticated;

create policy internal_notes_admin_select on public.internal_notes for select to authenticated
  using ((select private.is_admin()));
create policy internal_notes_admin_insert on public.internal_notes for insert to authenticated
  with check ((select private.is_admin()) and author_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- activity_events — admins see everything; clients see client-visible events
-- for projects they can access. Written only by SECURITY DEFINER code.
-- ---------------------------------------------------------------------------
grant select on public.activity_events to authenticated;
create policy activity_events_select on public.activity_events for select to authenticated using (
  (select private.is_admin())
  or (client_visible and project_id is not null and private.can_access_project(project_id))
);

-- ---------------------------------------------------------------------------
-- notification_outbox / deliveries — administrators can monitor; only the
-- server worker (service role) and SECURITY DEFINER functions write.
-- ---------------------------------------------------------------------------
grant select on public.notification_outbox to authenticated;
grant select on public.notification_deliveries to authenticated;
create policy outbox_admin_select on public.notification_outbox for select to authenticated
  using ((select private.is_admin()));
create policy deliveries_admin_select on public.notification_deliveries for select to authenticated
  using ((select private.is_admin()));
