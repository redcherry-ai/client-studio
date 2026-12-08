-- Enhancement E2a (spec v1.5 §4) — Brand Hub enums. Kept in their own migration:
-- a new enum value cannot be used in the same transaction that adds it.
alter type public.file_category add value if not exists 'brand_asset';
create type public.brand_asset_section as enum ('logo', 'guideline', 'imagery', 'approved_creative', 'font', 'other');
create type public.brand_asset_status as enum ('pending_verification', 'approved', 'archived');
create type public.brand_message_kind as enum ('tagline', 'description', 'tone', 'key_message', 'preferred_language', 'avoid_terms');
