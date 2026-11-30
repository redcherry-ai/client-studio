-- =============================================================================
-- Migration 002: relational schema
--
-- Tenant integrity: every tenant-owned row carries organisation_id, and
-- composite foreign keys ((x_id, organisation_id) -> parent(id, organisation_id))
-- make it impossible at the database level to attach a row to a parent that
-- belongs to a different organisation.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- profiles — one row per auth.users row (created by trigger)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  email           extensions.citext not null unique,
  full_name       text check (char_length(full_name) <= 200),
  phone           text check (char_length(phone) <= 50),
  -- Red Cherry administrator flag. Never writable by the `authenticated` role.
  is_admin        boolean not null default false,
  status          public.account_status not null default 'active',
  deactivated_at  timestamptz,
  deactivated_by  uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on column public.profiles.is_admin is
  'Red Cherry system administrator. Only settable with the service role (scripts/create-admin.ts).';

-- ---------------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------------
create table public.organisations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 200),
  slug        extensions.citext not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  status      public.organisation_status not null default 'active',
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- organisation_memberships
-- ---------------------------------------------------------------------------
create table public.organisation_memberships (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id) on delete restrict,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  role             public.org_role not null,
  status           public.account_status not null default 'active',
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deactivated_at   timestamptz,
  deactivated_by   uuid references public.profiles (id),
  unique (organisation_id, user_id)
);
create index on public.organisation_memberships (user_id);

-- ---------------------------------------------------------------------------
-- invitations — invitation-only registration (spec §3)
-- The raw token is never stored: only its SHA-256 hash, kept in
-- private.invitation_tokens (not reachable through the Data API). A fresh
-- token is minted each time the invitation email is (re)sent, invalidating
-- the previous link.
-- ---------------------------------------------------------------------------
create table public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id) on delete restrict,
  email            extensions.citext not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role             public.org_role not null,
  expires_at       timestamptz not null default (now() + interval '7 days'),
  invited_by       uuid not null references public.profiles (id),
  created_at       timestamptz not null default now(),
  last_sent_at     timestamptz,
  send_count       integer not null default 0,
  accepted_at      timestamptz,
  accepted_by      uuid references public.profiles (id),
  revoked_at       timestamptz,
  revoked_by       uuid references public.profiles (id),
  check (not (accepted_at is not null and revoked_at is not null))
);
-- Only one open invitation per email per organisation.
create unique index invitations_one_open_per_email
  on public.invitations (organisation_id, email)
  where accepted_at is null and revoked_at is null;

create table private.invitation_tokens (
  invitation_id  uuid primary key references public.invitations (id) on delete cascade,
  token_hash     bytea not null unique,
  created_at     timestamptz not null default now()
);
revoke all on private.invitation_tokens from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create sequence public.project_reference_seq start 1001;

create table public.projects (
  id                 uuid primary key default gen_random_uuid(),
  reference          text not null unique
                       default ('RC-' || lpad(nextval('public.project_reference_seq')::text, 5, '0')),
  organisation_id    uuid not null references public.organisations (id) on delete restrict,
  title              text not null check (char_length(title) between 2 and 200),
  description        text check (char_length(description) <= 10000),
  creative_brief     text check (char_length(creative_brief) <= 50000),
  assigned_admin_id  uuid references public.profiles (id),
  status             public.project_status not null default 'new_request',
  deadline           date,
  created_by         uuid references public.profiles (id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, organisation_id)
);
create index on public.projects (organisation_id, status);

-- ---------------------------------------------------------------------------
-- project_memberships — explicit project assignment (contributors need it)
-- The composite FK to organisation_memberships guarantees the user belongs to
-- the project's organisation.
-- ---------------------------------------------------------------------------
create table public.project_memberships (
  project_id       uuid not null,
  organisation_id  uuid not null,
  user_id          uuid not null,
  added_by         uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (user_id) references public.profiles (id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id) on delete cascade,
  foreign key (organisation_id, user_id) references public.organisation_memberships (organisation_id, user_id) on delete cascade
);
create index on public.project_memberships (user_id);

-- ---------------------------------------------------------------------------
-- job_requests (Stage 2 UI; structure + RLS created now)
-- ---------------------------------------------------------------------------
create table public.job_requests (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null references public.organisations (id) on delete restrict,
  project_id          uuid,
  submitted_by        uuid not null references public.profiles (id),
  title               text not null check (char_length(title) between 2 and 200),
  work_type           text check (char_length(work_type) <= 100),
  description         text check (char_length(description) <= 20000),
  deliverables        text check (char_length(deliverables) <= 10000),
  preferred_deadline  date,
  status              public.job_request_status not null default 'draft',
  -- Client-generated key: retries of the same submission never create duplicates.
  idempotency_key     uuid not null unique,
  submitted_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id)
);
create index on public.job_requests (organisation_id, status);

-- ---------------------------------------------------------------------------
-- project_messages (Project Discussion — client visible)
-- ---------------------------------------------------------------------------
create table public.project_messages (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  project_id       uuid not null,
  author_id        uuid not null references public.profiles (id),
  body             text not null check (char_length(body) between 1 and 20000),
  idempotency_key  uuid not null unique,
  created_at       timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id) on delete cascade
);
create index on public.project_messages (project_id, created_at);

-- ---------------------------------------------------------------------------
-- project_files — metadata for every stored object
-- ---------------------------------------------------------------------------
create table public.project_files (
  id                 uuid primary key default gen_random_uuid(),
  organisation_id    uuid not null references public.organisations (id) on delete restrict,
  project_id         uuid,
  job_request_id     uuid,
  message_id         uuid,
  uploaded_by        uuid not null references public.profiles (id),
  category           public.file_category not null,
  bucket             text not null check (bucket in ('quarantine', 'project-files')),
  object_path        text not null,
  original_filename  text not null check (char_length(original_filename) between 1 and 255),
  mime_type          text check (char_length(mime_type) <= 255),
  -- Confirmed requirement: 100 MB (104,857,600 bytes) per individual file.
  size_bytes         bigint not null check (size_bytes between 0 and 104857600),
  sha256             text check (sha256 ~ '^[0-9a-f]{64}$'),
  status             public.file_status not null default 'pending_upload',
  scan_status        public.scan_status not null default 'pending',
  scanned_at         timestamptz,
  client_visible     boolean not null default true,
  created_at         timestamptz not null default now(),
  released_at        timestamptz,
  deleted_at         timestamptz,
  unique (bucket, object_path),
  unique (id, organisation_id),
  check (project_id is not null or job_request_id is not null),
  -- A file can only be released once it has been scanned clean.
  check (status <> 'available' or scan_status = 'clean'),
  -- Object paths always start with the owning organisation id.
  check (object_path like (organisation_id::text || '/%')),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id),
  foreign key (job_request_id, organisation_id) references public.job_requests (id, organisation_id),
  foreign key (message_id, organisation_id) references public.project_messages (id, organisation_id)
);
create index on public.project_files (project_id, created_at);
create index on public.project_files (job_request_id);

-- ---------------------------------------------------------------------------
-- artwork_versions — versioned proofs
-- ---------------------------------------------------------------------------
create table public.artwork_versions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  project_id       uuid not null,
  version_number   integer not null check (version_number > 0),
  file_id          uuid not null,
  status           public.artwork_version_status not null default 'draft',
  notes            text check (char_length(notes) <= 10000),
  created_by       uuid not null references public.profiles (id),
  created_at       timestamptz not null default now(),
  published_at     timestamptz,
  published_by     uuid references public.profiles (id),
  superseded_at    timestamptz,
  unique (project_id, version_number),
  unique (id, organisation_id),
  unique (id, project_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id),
  foreign key (file_id, organisation_id) references public.project_files (id, organisation_id)
);
-- At most ONE current published version per project.
create unique index artwork_versions_one_published
  on public.artwork_versions (project_id) where status = 'published';

-- ---------------------------------------------------------------------------
-- artwork_feedback — linked to the exact version reviewed
-- ---------------------------------------------------------------------------
create table public.artwork_feedback (
  id                  uuid primary key default gen_random_uuid(),
  organisation_id     uuid not null,
  project_id          uuid not null,
  artwork_version_id  uuid not null,
  author_id           uuid not null references public.profiles (id),
  kind                public.feedback_kind not null,
  body                text check (char_length(body) <= 20000),
  attachment_file_id  uuid,
  idempotency_key     uuid not null unique,
  created_at          timestamptz not null default now(),
  check (body is not null or attachment_file_id is not null),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id),
  foreign key (artwork_version_id, organisation_id) references public.artwork_versions (id, organisation_id),
  foreign key (artwork_version_id, project_id) references public.artwork_versions (id, project_id),
  foreign key (attachment_file_id, organisation_id) references public.project_files (id, organisation_id)
);
create index on public.artwork_feedback (artwork_version_id);

-- ---------------------------------------------------------------------------
-- artwork_approval_permissions — explicit, separately granted approval authority
-- project_id NULL = organisation-wide authority.
-- ---------------------------------------------------------------------------
create table public.artwork_approval_permissions (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null,
  user_id          uuid not null,
  project_id       uuid,
  granted_by       uuid not null references public.profiles (id),
  granted_at       timestamptz not null default now(),
  revoked_at       timestamptz,
  revoked_by       uuid references public.profiles (id),
  revoke_reason    text check (char_length(revoke_reason) <= 500),
  foreign key (user_id) references public.profiles (id),
  foreign key (organisation_id, user_id) references public.organisation_memberships (organisation_id, user_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id)
);
create unique index approval_permissions_one_active
  on public.artwork_approval_permissions (organisation_id, user_id, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where revoked_at is null;

-- ---------------------------------------------------------------------------
-- approval_declarations — the wording a client confirms (versioned)
-- ---------------------------------------------------------------------------
create table public.approval_declarations (
  version     text primary key,
  body        text not null,
  is_current  boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index approval_declarations_one_current on public.approval_declarations (is_current) where is_current;

insert into public.approval_declarations (version, body, is_current) values (
  'v1',
  'I confirm that I am authorised to approve this artwork on behalf of my organisation. '
  || 'I have reviewed this specific version, including all text, spelling, imagery, colours, '
  || 'dimensions and contact details, and I approve it for production. I understand that any '
  || 'changes after approval may require a new proof and a fresh approval.',
  true
);

-- ---------------------------------------------------------------------------
-- artwork_approvals — IMMUTABLE formal approval records
-- Written only by public.approve_artwork(); UPDATE/DELETE/TRUNCATE blocked.
-- Snapshot columns preserve exactly what was approved.
-- ---------------------------------------------------------------------------
create table public.artwork_approvals (
  id                   uuid primary key default gen_random_uuid(),
  organisation_id      uuid not null,
  project_id           uuid not null,
  artwork_version_id   uuid not null,
  approver_id          uuid not null references public.profiles (id),
  permission_id        uuid not null references public.artwork_approval_permissions (id),
  declaration_version  text not null references public.approval_declarations (version),
  declaration_text     text not null,
  project_title        text not null,
  version_number       integer not null,
  artwork_filename     text not null,
  artwork_sha256       text,
  idempotency_key      uuid not null unique,
  approved_at          timestamptz not null default now(),
  unique (artwork_version_id, approver_id),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id),
  foreign key (artwork_version_id, organisation_id) references public.artwork_versions (id, organisation_id),
  foreign key (artwork_version_id, project_id) references public.artwork_versions (id, project_id)
);

create trigger artwork_approvals_immutable
  before update or delete on public.artwork_approvals
  for each row execute function private.reject_mutation();
create trigger artwork_approvals_no_truncate
  before truncate on public.artwork_approvals
  for each statement execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- internal_notes — Red Cherry only, never visible to clients
-- ---------------------------------------------------------------------------
create table public.internal_notes (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references public.organisations (id) on delete restrict,
  project_id       uuid,
  author_id        uuid not null references public.profiles (id),
  body             text not null check (char_length(body) between 1 and 20000),
  created_at       timestamptz not null default now(),
  foreign key (project_id, organisation_id) references public.projects (id, organisation_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- activity_events — append-only audit trail
-- ---------------------------------------------------------------------------
create table public.activity_events (
  id               bigint generated always as identity primary key,
  organisation_id  uuid references public.organisations (id) on delete restrict,
  project_id       uuid references public.projects (id) on delete restrict,
  actor_id         uuid references public.profiles (id) on delete set null,
  event_type       text not null,
  entity_type      text not null,
  entity_id        text,
  client_visible   boolean not null default false,
  metadata         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);
create index on public.activity_events (organisation_id, created_at desc);
create index on public.activity_events (project_id, created_at desc);

create trigger activity_events_append_only
  before update or delete on public.activity_events
  for each row execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- notification_outbox / notification_deliveries — durable email queue
-- ---------------------------------------------------------------------------
create table public.notification_outbox (
  id                 uuid primary key default gen_random_uuid(),
  event_type         text not null,
  template           text not null,
  recipient_user_id  uuid references public.profiles (id) on delete set null,
  recipient_email    extensions.citext not null,
  organisation_id    uuid references public.organisations (id) on delete set null,
  project_id         uuid references public.projects (id) on delete set null,
  -- Payload holds identifiers and display text only: never file contents,
  -- never raw invitation tokens or other secrets.
  payload            jsonb not null default '{}'::jsonb,
  -- Prevents duplicate emails for the same underlying event.
  dedupe_key         text not null unique,
  status             public.outbox_status not null default 'pending',
  attempts           integer not null default 0,
  max_attempts       integer not null default 8,
  next_attempt_at    timestamptz not null default now(),
  locked_at          timestamptz,
  locked_by          text,
  last_error         text,
  sent_at            timestamptz,
  created_at         timestamptz not null default now()
);
create index notification_outbox_due on public.notification_outbox (next_attempt_at)
  where status in ('pending', 'failed', 'processing');

create table public.notification_deliveries (
  id                   bigint generated always as identity primary key,
  outbox_id            uuid not null references public.notification_outbox (id) on delete cascade,
  attempt              integer not null,
  provider             text not null,
  provider_message_id  text,
  status               public.delivery_status not null,
  error                text,
  attempted_at         timestamptz not null default now()
);
create index on public.notification_deliveries (outbox_id);

create trigger notification_deliveries_append_only
  before update or delete on public.notification_deliveries
  for each row execute function private.reject_mutation();

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger touch before update on public.organisations for each row execute function private.touch_updated_at();
create trigger touch before update on public.organisation_memberships for each row execute function private.touch_updated_at();
create trigger touch before update on public.projects for each row execute function private.touch_updated_at();
create trigger touch before update on public.job_requests for each row execute function private.touch_updated_at();
