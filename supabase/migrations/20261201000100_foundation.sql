-- =============================================================================
-- Red Cherry Client Studio — Migration 001: foundation
-- Schemas, extensions, enum types, shared utility functions.
--
-- Security model summary (see docs/architecture.md):
--   * `public`  — tables exposed through the Data API, every table has RLS.
--   * `private` — helper functions used by RLS policies. NOT exposed via the API.
--   * Privileged state changes (accepting invitations, formal approvals,
--     notification claiming) go through SECURITY DEFINER functions that
--     re-validate the caller; direct table writes for those are not granted.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create extension if not exists citext with schema extensions;

-- Do not let newly created functions be executable by everyone by default.
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema private revoke execute on functions from public, anon;

-- ---------------------------------------------------------------------------
-- Enumerated types
-- ---------------------------------------------------------------------------
create type public.account_status as enum ('active', 'deactivated');

create type public.organisation_status as enum ('active', 'archived');

-- Client roles inside an organisation. Red Cherry administrators are NOT an
-- organisation role; they are flagged on profiles.is_admin (service-role only).
create type public.org_role as enum ('client_manager', 'client_contributor');

create type public.project_status as enum (
  'new_request',
  'awaiting_review',
  'in_progress',
  'awaiting_client_feedback',
  'changes_requested',
  'awaiting_final_approval',
  'approved',
  'completed',
  'archived'
);

create type public.job_request_status as enum (
  'draft', 'submitted', 'under_review', 'converted', 'declined', 'withdrawn'
);

create type public.file_category as enum (
  'source',             -- client supplied source / brief material
  'request_attachment', -- attached to a job request
  'feedback',           -- annotated PDF / supporting material for a proof
  'message_attachment', -- attached to a discussion message
  'proof',              -- Red Cherry artwork proof (versioned)
  'deliverable'         -- final deliverable
);

create type public.file_status as enum (
  'pending_upload', -- intent recorded, bytes not yet received
  'quarantined',    -- bytes received, awaiting malware scan
  'available',      -- scanned clean, released for download
  'rejected',       -- scan found a threat or validation failed
  'deleted'
);

create type public.scan_status as enum ('pending', 'clean', 'infected', 'error');

-- Proof status is deliberately separate from project status (spec §6).
create type public.artwork_version_status as enum ('draft', 'published', 'superseded', 'withdrawn');

create type public.feedback_kind as enum ('comment', 'change_request');

create type public.outbox_status as enum ('pending', 'processing', 'sent', 'failed', 'dead');

create type public.delivery_status as enum ('sent', 'failed');

-- ---------------------------------------------------------------------------
-- Utility: updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Utility: block UPDATE / DELETE on append-only tables.
create or replace function private.reject_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Table %.% is append-only; % is not permitted', tg_table_schema, tg_table_name, tg_op
    using errcode = '42501';
end;
$$;
