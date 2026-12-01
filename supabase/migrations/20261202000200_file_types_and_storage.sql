-- =============================================================================
-- Migration 008: upload type validation + storage hardening (Stage 1 audit)
--
-- * File types are validated by extension against an allow-list. Executables,
--   scripts and web pages are rejected for every role. The list MUST match
--   src/lib/files/types.ts (a test checks both directions).
-- * Uploads can only be registered with the sanitised object path layout
--   <organisation_id>/<file_id>/<filename>.
-- =============================================================================

create or replace function private.allowed_upload_extension(p_filename text)
returns boolean
language sql immutable
set search_path = ''
as $$
  -- coalesce: a filename with no extension must be FALSE, not NULL (a CHECK
  -- constraint treats NULL as passing).
  select coalesce(lower(substring(p_filename from '\.([A-Za-z0-9]{1,10})$')) = any (array[
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic', 'heif', 'svg', 'ai', 'eps', 'psd', 'psb', 'indd', 'idml', 'indt', 'inx', 'sketch', 'fig', 'xd', 'afdesign', 'afphoto', 'afpub', 'cdr', 'dng', 'raw', 'cr2', 'nef', 'otf', 'ttf', 'woff', 'woff2', 'mp4', 'mov', 'm4v', 'mp3', 'wav', 'zip'
  ]), false);
$$;
grant execute on function private.allowed_upload_extension(text) to authenticated, service_role;

alter table public.project_files
  add constraint project_files_allowed_type check (private.allowed_upload_extension(original_filename)),
  add constraint project_files_path_layout check (
    object_path ~ ('^' || organisation_id::text || '/' || id::text || '/[^/]+$')
  ),
  add constraint project_files_no_control_chars check (original_filename !~ '[[:cntrl:]/\\]');

-- Expose the allow-list to the test suite (service role only) so the TS and
-- SQL copies can be compared.
create or replace function public.allowed_upload_extensions_check(p_filenames text[])
returns table (filename text, allowed boolean)
language sql stable
set search_path = ''
as $$
  select f, private.allowed_upload_extension(f) from unnest(p_filenames) as f;
$$;
revoke execute on function public.allowed_upload_extensions_check(text[]) from public, anon, authenticated;
grant execute on function public.allowed_upload_extensions_check(text[]) to service_role;
