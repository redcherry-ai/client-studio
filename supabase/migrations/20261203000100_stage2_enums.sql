-- =============================================================================
-- Migration 009 — Stage 2 enumerations (kept separate: new enum values cannot
-- be used in the same transaction that creates them).
-- See docs/stage-2-plan.md §2.
-- =============================================================================

-- Project statuses (Stage 2 brief §3)
alter type public.project_status rename value 'awaiting_client_feedback' to 'awaiting_client_review';
alter type public.project_status add value if not exists 'awaiting_information' after 'new_request';
alter type public.project_status add value if not exists 'accepted' after 'awaiting_information';
alter type public.project_status add value if not exists 'on_hold' after 'completed';
alter type public.project_status add value if not exists 'declined' after 'on_hold';
-- 'awaiting_review' (Awaiting Red Cherry Review) is retired: rows are moved to
-- 'new_request' in migration 010 and the value is refused by a guard trigger.

-- Job request statuses — kept separate from project statuses.
alter type public.job_request_status rename value 'converted' to 'accepted';
alter type public.job_request_status add value if not exists 'awaiting_information' after 'under_review';

-- File categories (Stage 2 brief §9 + mood board addendum)
alter type public.file_category add value if not exists 'working_file';      -- Red Cherry Working Files (always internal)
alter type public.file_category add value if not exists 'client_document';   -- Client-Facing Documents
alter type public.file_category add value if not exists 'moodboard_image';   -- inspiration images (JPG/PNG/WEBP)

create type public.project_priority as enum ('low', 'normal', 'high', 'urgent');
create type public.briefing_method as enum ('written', 'moodboard', 'both');
create type public.moodboard_status as enum ('draft', 'submitted', 'archived');
create type public.moodboard_item_type as enum ('uploaded_image', 'external_link');
create type public.request_update_kind as enum ('info_request', 'client_reply', 'decision', 'moodboard_revision');
