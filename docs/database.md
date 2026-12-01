# Database design

Migrations: `supabase/migrations/` (applied in order; `npm run db:reset` rebuilds locally).
Generated types: `src/lib/supabase/database.types.ts` (`npm run db:types`).

```mermaid
erDiagram
  profiles ||--o{ organisation_memberships : "has"
  organisations ||--o{ organisation_memberships : "has"
  organisations ||--o{ invitations : "issues"
  organisations ||--o{ projects : "owns"
  projects ||--o{ project_memberships : "assigns"
  organisation_memberships ||--o{ project_memberships : "must exist"
  organisations ||--o{ job_requests : "submits"
  projects ||--o{ project_files : "stores"
  job_requests ||--o{ project_files : "attaches"
  project_messages ||--o{ project_files : "attaches"
  projects ||--o{ artwork_versions : "versions"
  project_files ||--|| artwork_versions : "proof file"
  artwork_versions ||--o{ artwork_feedback : "receives"
  organisation_memberships ||--o{ artwork_approval_permissions : "granted to"
  artwork_versions ||--o{ artwork_approvals : "approved as"
  artwork_approval_permissions ||--o{ artwork_approvals : "authorised by"
  approval_declarations ||--o{ artwork_approvals : "wording"
  projects ||--o{ project_messages : "discussion"
  projects ||--o{ internal_notes : "admin only"
  organisations ||--o{ activity_events : "audit"
  notification_outbox ||--o{ notification_deliveries : "attempts"
```

| Table | Purpose | Notable constraints |
|---|---|---|
| `profiles` | One per Auth user (trigger-created) | `is_admin` not API-writable; `status` admin-only (not self) |
| `organisations` | Client tenants | `slug` unique; `archived` suspends all client access |
| `organisation_memberships` | User ↔ org with `client_manager` / `client_contributor` | unique (org, user); org/user immutable; deactivation revokes approval authority |
| `invitations` | Invitation-only registration | one open invite per (org, email); 7-day expiry; admins may only revoke via API |
| `private.invitation_tokens` | SHA-256 of current token | not exposed through the Data API at all |
| `projects` | Project, reference `RC-01001…`, status, deadline, assigned admin | `unique (id, organisation_id)` for composite FKs |
| `project_memberships` | Contributor project assignment | composite FK to membership ⇒ user must belong to the project's org |
| `job_requests` | Draft / submitted requests | `idempotency_key` unique (duplicate-safe submit) |
| `project_files` | Metadata for every stored object | ≤ 104,857,600 bytes; `available` ⇒ `scan_status = clean`; path prefixed by org id |
| `artwork_versions` | Versioned proofs | unique (project, version_number); **one `published` per project** |
| `artwork_feedback` | Comments / change requests on an exact version | append-only for clients; `idempotency_key` |
| `artwork_approval_permissions` | Explicit approver authority, org-wide (`project_id` null) or per project | one active grant per scope; grant→revoke only |
| `approval_declarations` | Versioned approval wording | one `is_current` |
| `artwork_approvals` | **Immutable** formal approvals with snapshots | unique (version, approver); `idempotency_key`; UPDATE/DELETE/TRUNCATE blocked |
| `project_messages` | Client-visible discussion | `idempotency_key` |
| `internal_notes` | Red Cherry-only notes | admin-only RLS |
| `activity_events` | Append-only audit trail (generic row-audit trigger + workflow events) | UPDATE/DELETE blocked |
| `notification_outbox` | Durable email queue | `dedupe_key` unique; status/attempt/backoff columns |
| `notification_deliveries` | Every delivery attempt | append-only |

**Project status vs proof status** are separate enums (`project_status`, `artwork_version_status`), per spec §6.

**Data-retention note:** the immutability triggers mean a future retention/purge job must run as a documented, audited maintenance procedure (temporarily disabling the trigger in a single transaction). This is deliberate.

## Stage 2 additions (migrations 009–011)
| Table / change | Purpose | Notable rules |
|---|---|---|
| `project_categories` | Editable categories (8 seeded) | admins write; everyone signed in reads |
| `projects` + `category_id`, `priority`, `requested_completion_date`, `agreed_completion_date` (was `deadline`), `archived_at`, `source_job_request_id`, `last_activity_at` | Full project model | `source_job_request_id` unique ⇒ one project per request; Stage 3 statuses refused for the admin UI; archive date maintained automatically |
| `job_requests` + category, intended use, additional notes, briefing method, creative-direction fields, `submitted_snapshot`, decision fields | Requests per brief §3 + addendum | status / project link change only through workflow functions; snapshot frozen at submission |
| `job_request_updates` | Append-only request thread: info requests, client replies (addenda), decisions, mood-board revisions | written only by functions |
| `project_moodboards`, `moodboard_items`, `moodboard_revisions` | Mood boards (addendum §6) | same tenant rules as requests/projects; http(s)-only links; raster-only images; soft removal after submission; revisions append-only |
| `project_files` + lifecycle columns; categories `working_file`, `client_document`, `moodboard_image` | Upload / scan pipeline, visibility | created only via `create_upload_slot()`; working files always internal (CHECK); visibility only via `set_file_visibility()` |

Workflow functions: `submit_job_request`, `request_more_information`, `add_job_request_reply`, `accept_job_request` (row lock + unique key, idempotent), `decline_job_request`, `mark_job_request_under_review`, `create_upload_slot`, `complete_upload`, `remove_file`, `set_file_visibility`, `record_file_download`, `reorder_moodboard_items`, `submit_moodboard_changes`; worker-only: `claim_files_for_scan`, `record_scan_result`, `cleanup_abandoned_uploads`.
