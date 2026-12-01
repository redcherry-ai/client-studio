-- =============================================================================
-- Migration 015 — Stage 3 enumerations (separate transaction; see migration 009)
-- =============================================================================
create type public.proof_status as enum ('draft', 'awaiting_client_review', 'changes_requested', 'approved', 'archived');
create type public.version_review_status as enum ('not_published', 'awaiting_review', 'changes_requested', 'approved');
create type public.feedback_status as enum ('submitted', 'acknowledged', 'in_progress', 'resolved', 'superseded');
-- client          = designated client approver, in the portal
-- internal        = authorised Red Cherry administrator (Red Cherry internal approval)
-- client_recorded = client approval received outside the portal, recorded by Red Cherry (decision #7)
create type public.approval_type as enum ('client', 'internal', 'client_recorded');
create type public.feedback_file_kind as enum ('annotated_pdf', 'supporting');
