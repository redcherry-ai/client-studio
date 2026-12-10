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

## Stage 3 Milestone 1 additions (migrations 014–017)
| Table / change | Purpose | Notable rules |
|---|---|---|
| `app_settings` | Singleton runtime settings; `max_upload_bytes` (default 52,428,800 = 50 MB) | validated 1 B–100 MB; service role writes (`scripts/set-upload-limit.mjs`); effective limit = lower of setting and bucket limit |
| `proof_packages` (+ `proof_package_reviewers`) | One deliverable under review (artwork or **website preview**); status, current version | clients see only once published; admins create drafts; website fields only on website packages; staging origin must pass `is_safe_preview_url` |
| `artwork_versions` + package, review status, requested review date, preview URL, deployment ref, source revision | Numbered versions | number assigned on publish, unique per package; one current per package; published versions immutable (forward-only status); no direct admin/client writes |
| `artwork_version_files` | Files in a version (role artwork / screenshot / supporting PDF) with name / size / SHA-256 snapshot | frozen once the version leaves draft — even for the service role |
| `artwork_feedback` + package (derived), status fields; `artwork_feedback_files`, `artwork_feedback_amendments`, `artwork_feedback_items` | Feedback, attachments, later additions, page-specific website items | text permanent (only status changes); amendments/files append-only; no direct client inserts (submit function in M3) |
| `artwork_approval_permissions` + `proof_package_id` | Approver authority scoped to org, project or one package | grant → revoke only |
| `artwork_approvals` + `approval_type` (client / internal / client_recorded), approver role, confirmation, website URL + deployment ref; `artwork_approval_files` | Separate client and Red Cherry approvals with exact approved files and checksums | type shape CHECK (internal never has a client permission or client role); one client-type and one internal approval per version; immutable |
| `profiles.can_approve_internally` | Who may give a Red Cherry internal approval | admins only (CHECK); not writable through the API |
| `projects.client_signoff_required` | Whether client sign-off is required (default true) | |
| `website_pages` | Website page list per package | admin write; members read once published; path/URL validated |
| `launch_checklist_templates`, `website_launch_checks` | Configurable launch checklist | Red Cherry only |
| Vault secret per website package | Staging username/password | `set_staging_credentials` (admin), `reveal_staging_credentials` (project members, published packages only); both audited, values never logged or emailed |

Stage 3 Milestone 2 functions (migration 018, admin only): `create_proof_package`, `save_draft_version`, `add_version_file`, `remove_version_file`, `discard_draft_version`, `publish_artwork_version(version, idempotency_key)`. Packages can no longer be inserted directly; at most one draft version per package.

Stage 3 Milestone 3 functions (migration 019): `submit_artwork_feedback(version, kind, body, items, files, idempotency_key)` — clients with project access only; `add_feedback_amendment(feedback, body)` — author only. Feedback attachments are `feedback`-category uploads, visible to Red Cherry and the project team only (private storage, signed downloads).

Stage 3 Milestone 4 functions (migration 020, admin only): `set_feedback_status(feedback, status)`, `set_feedback_item_status(item, status)`. Both audited (`feedback.status_changed`).

Stage 3 Milestone 5 (migration 021): `approval_declarations.kind` (one current wording per kind); `approve_artwork`, `record_artwork_approval`, `approve_internally`; `set_launch_check`, `set_launch_status`. Direct updates of `website_launch_checks` are revoked (the function records who ticked each item and when). Approving no longer changes the project status (decision B).

Stage 3 Milestone 6 (migration 022): `package_final_files` + `publish_final_files(package, files, note, idempotency_key)`. Dashboards now count proof packages (not project statuses) and the "Waiting on" marker follows proof states.

## Enhancement E2a — Brand Hub (migrations 025–027)
| Table / change | Purpose | Notable rules |
|---|---|---|
| `brand_profiles` (+ `brand_profile_members`) | One default brand per organisation (created automatically); more are optional | Red Cherry creates brands and restrictions; a restricted brand is visible only to its named members; `clients_can_edit` lets client managers add and update |
| `brand_assets`, `brand_asset_versions` | Logos, guidelines, imagery, approved creative, fonts | Every version **references** a `project_files` row (no copies); versions are append-only; client uploads start *pending verification* |
| `brand_colours`, `brand_typography`, `brand_messaging` | Colours (HEX/RGB/CMYK/Pantone as supplied, never converted), typefaces, voice and messaging | Validated by CHECKs; editors write directly under RLS |
| `project_brand_asset_references` | A job request or project pins an **exact** asset version | Removable only while a request is a draft; listed in the request's submitted snapshot |
| `project_files.brand_profile_id`, category `brand_asset` | Brand Hub uploads use the normal upload/scan pipeline and 50 MB limit | Files used by the Brand Hub, approvals or final deliveries cannot be deleted (`guard_in_use` trigger) |

Functions: `create_brand_upload_slot`, `add_brand_asset`, `add_brand_asset_version`, `set_brand_asset_status`, `promote_file_to_brand_hub` (admin), `reference_brand_asset`, `remove_brand_asset_reference`. `request_snapshot` and `record_file_download` extended.

## Enhancement E2b — briefing templates (migrations 028–029)
| Table / change | Purpose | Notable rules |
|---|---|---|
| `brief_templates` | A template's name, description and status (draft / published / archived); one *fallback* (General) | Red Cherry only; clients see published templates |
| `brief_template_fields` | The editable working copy of the questions (12 answer types, help text, required, "optional for mood-board briefs", choices, order) | Red Cherry only; editing never changes what clients see until published |
| `brief_template_versions` | Each publish freezes the questions | Append-only; clients read the current published version, or the version their own request used |
| `brief_template_categories` | Which categories a template serves | Several templates per category → the client chooses; none → General |
| `job_requests.brief_template_version_id`, `job_request_brief_responses` | The version a request uses and its answers | Answers validated by type server-side; only the requester / organisation managers while a draft; required questions checked on submission; the submitted snapshot holds the exact questions and answers |

Request **essentials** (name, category, deliverables, use, deadline, briefing method, written description, mood board) stay fixed columns. The former optional creative-direction questions are now the editable *General design brief* template (decision F3); drafts that already had those answers keep them.

Functions: `publish_brief_template`, `duplicate_brief_template`, `set_brief_template_archived` (admin); `set_request_brief_template`, `save_brief_answers`, `get_brief_missing` (client); `submit_job_request` and `request_snapshot` extended. Eight starter templates are seeded and published.

## Enhancement E2c — duplicate job requests (migration 030)
| Table / change | Purpose | Notable rules |
|---|---|---|
| `job_requests.duplicated_from_request_id`, `duplicated_from_project_id`, `review_keys` | Where a repeat draft came from, and which copied answers to re-check (deliverables, dates, numbers) | set only by `duplicate_job_request` |
| `job_request_file_references` | Earlier supporting files reused by a new request (no copy of the stored file) | visible to the new request's people; removable while a draft; such files cannot be deleted |
| `projects.repeat_of_project_id` | A repeat project started by Red Cherry | set only by `repeat_project` |

Functions: `duplicate_job_request(source request or project, copy mood board?, reuse files?, idempotency key)` — organisation managers only; new **draft**; copies category, essentials and template answers (re-validated against the latest template), the current versions of Brand Hub assets still visible and not archived, optionally the mood board (same image files) and supporting files (by reference). Never copies status, deadlines, approvals, notes, prices, notifications or permissions. `remove_request_file_reference`; `repeat_project` (admin). `clean_brief_answer`, `guard_file_in_use` and `request_snapshot` extended.

## Enhancement E3a — approval checklists (migration 031)
* `approval_checklist_templates` (audience `client` or `internal`, draft / published / archived) with an editable working copy in `approval_checklist_items` (label, guidance, required, N/A allowed, reason required for N/A). Administrators only.
* `publish_approval_checklist` freezes the items into an append-only `approval_checklist_versions` row (items keyed `item_1…`). A checklist with no items cannot be published.
* `approval_checklist_category_defaults`: one client and one internal default per category (decision F4). Seeded starter checklists: Packaging, Website, Print (client) and a Red Cherry pre-release check (internal). All editable.
* `proof_packages.client_checklist_template_id` / `internal_checklist_template_id`: a per-proof choice that overrides the category default.
* `publish_artwork_version` now stamps `artwork_versions.client_checklist_version_id` / `internal_checklist_version_id`. `guard_artwork_version` makes both immutable after publication, so later template edits never change a published version or its approvals. Archived checklists are not applied.
* `approve_artwork` / `approve_internally` take `p_checklist jsonb` (`{"item_1": {"value": "checked"}, "item_2": {"value": "na", "reason": "…"}}`). `private.validate_checklist` refuses anything incomplete (`checklist_incomplete`, `checklist_na_not_allowed`, `checklist_reason_required`, `checklist_invalid`; the item label is in the error detail). Nothing is pre-ticked. The answers go into `approval_checklist_responses` (append-only) in the same transaction as the approval.
* `record_artwork_approval` (approvals received by email or phone) carries no client checklist, because the client did not complete one in the portal.
* RLS: clients can read only the **client** checklist version frozen on a published version they can see, and the responses to non-internal approvals in their own organisation. Internal checklists and their answers are Red Cherry-only.
* Checklists support, and do not replace, technical preflight, regulatory compliance assessment or professional quality assurance; this is stated wherever they appear.

## Enhancement E3b — design concept selection (migrations 032–033)
* New proof type `concept_selection` and proof status `direction_selected` (enum values added in their own migration, 032).
* `design_concepts` (auto-labelled A, B, C…; title, description, rationale, brief / mood board reference) and `design_concept_files` (proof-category files from the same project). Administrators only until published.
* Package settings on `proof_packages`: `concept_allow_multiple`, `concept_allow_ranking`, `concept_allow_changes`, `concept_allow_none`, `concept_final_restricted` (final selection by designated approvers only, or by anyone on the project).
* `publish_concept_review(package, key, message)`: needs at least two concepts, each with released files. It snapshots filenames and checksums, makes the files visible to the client, emails the reviewers (or the project's client team) with `client_concepts_ready`, and freezes the concepts, their files and the settings (guard triggers, even for the service role).
* `submit_concept_response(package, kind 'preference'|'final', items, key, none_suitable, reason, combination_note)`:
  * Validates against the settings: one or several choices, distinct ranks, change requests, "none suitable".
  * The final selection follows the designated-approver rule.
  * Responses (`concept_responses` / `concept_response_items`) are append-only. A new response points to the same person's previous one of the same kind (`supersedes_id`); nothing is overwritten.
  * A final selection sets `selected_response_id` and the status `direction_selected` (or `changes_requested` when none are suitable).
  * Red Cherry is emailed immediately (`admin_concept_response`).
  * Administrators cannot respond on a client's behalf.
* **Never an approval:** the check `concept_never_approved` and triggers on `artwork_versions` / `artwork_approvals` refuse versions and approvals in a concept package.
* `develop_concept(concept)` (administrators) creates a normal artwork package with `developed_from_concept_id`, and a draft version 1 holding the concept's files. It is idempotent. It sets `concept_closed_at`, after which no further selections are accepted.
* RLS: project members see a published review's concepts, files and every response, so reviewers can compare notes. Other organisations see nothing.

## Enhancement E3c — website feedback device and browser details (migration 034)
* **Clean page links:** `private.clean_page_url(text)` removes query parameters that could carry secrets or personal details (tokens, sessions, passwords, signatures, codes, keys, email, phone…) and tracking parameters (`utm_*`, `gclid`, `fbclid`…). It keeps a `#fragment` only when it looks like an anchor. `submit_artwork_feedback` cleans every page link before storing it. The migration cleaned existing links once, and the check `feedback_item_url_clean` keeps them clean.
* `feedback_item_diagnostics`: one row per set of details for a website feedback item.
  * Columns: `same_device` (yes / no / unknown), `device_type` (desktop, laptop, tablet, phone, other), `browser`, `os` (up to 100 characters each), viewport width and height (both or neither), and `steps` (up to 4000 characters).
  * `sources` records where each value came from: `studio` (captured by Client Studio from the browser in use), `client` (typed or changed by the client), or `preview` (reserved for a future preview-site widget; **not implemented**).
  * Nothing else is collected: no raw User-Agent string, IP address, browsing history, screen recording or device identifier.
  * Append-only. RLS: administrators, plus members who can access the project. Other organisations see nothing. Clients can only read; all writes go through functions.
* `submit_artwork_feedback` accepts an optional `diagnostics` object per website item. The server action decides the sources: device, browser and OS count as `studio` only when the client said the problem was on the device in use **and** the value matches what the request's own User-Agent says. Window size counts as `studio` only when it was captured and not edited. Anything else is `client`.
* `correct_feedback_diagnostics(item, diagnostics)`: the feedback's author or a client manager of the organisation (not administrators) adds a corrected set.
  * A changed value is labelled `client`; an unchanged value keeps its source. The new row points to the old one (`supersedes_id`), and both are shown.
  * Refused for closed projects.
  * Logs `feedback.diagnostics_corrected` and emails Red Cherry immediately (`admin_diagnostics_corrected`).
* Screenshots continue to use the existing private feedback files (signed downloads only).

## Enhancement E3d — version comparison and PDF page previews (migration 035)
* `artwork_versions.change_summary` ("what changed in this version", up to 2000 characters).
  * Red Cherry writes it on the draft with `set_version_change_summary` (administrators only, drafts only).
  * Once published it is frozen with the rest of the version (`guard_artwork_version`, even for the service role).
  * Clients see it only on published versions, because RLS already hides drafts.
* **Compare versions** (`/projects/:id/proofs/:pkg/compare`, and the admin equivalent):
  * Two versions side by side on desktop; on phones, one at a time with a switch.
  * The page lists only versions the viewer can see: published, superseded or withdrawn for clients, plus the draft for Red Cherry.
  * Images and PDF pages are previewed; other formats show "No preview for this file type" with a download link.
* `file_previews` (one row per file: status `pending` / `processing` / `ready` / `failed` / `unsupported`, attempts, page count) and `file_preview_pages` (one row per rendered page and its storage path):
  * **Visibility:** a row is visible exactly when its underlying `project_files` row is visible to the caller. The policies check through `project_files` RLS, so a proof hidden until publishing has hidden previews too, and other organisations see nothing.
  * **Writes:** clients and administrators can only read. Writes come from the worker through `claim_files_for_preview` and `record_file_preview`, which run as the service role only.
* **Rendering (scan worker):**
  * After each scan pass, the worker queues released proof PDFs and renders their first pages (`PREVIEW_MAX_PAGES`, default 20; 0 turns it off). It uses poppler-utils (`pdfinfo`, `pdftoppm`), and the longest side of each page is 1400 px.
  * Pages are stored as PNG in the private `project-files` bucket under `previews/<file id>/`.
  * Files that aren't really PDFs are marked `unsupported`. Failures are retried up to 3 times and then marked `failed`.
  * Existing proof PDFs are picked up automatically.
* **Serving:** `/api/files/:id/preview?page=N` checks the file as the user (RLS) and redirects to a 5-minute signed link. Clients never read storage directly.
* **Deployment note:** the worker image now installs `poppler-utils`, and page previews run wherever the scan worker runs. The production worker host is not provisioned yet (infrastructure note 2), so PDF previews have been tested locally only. The updated worker image has not been rebuilt here; that happens at deployment. While a PDF has no preview yet, the page says so and offers the download.

## Enhancement E3e — approval certificates (migration 036)
* No new table: a certificate is generated on demand from the immutable `artwork_approvals` record (with its approved files, checklist responses and declaration), so it always matches the record.
* `GET /api/approvals/:id/certificate`:
  * Loads the record **as the viewer**. RLS decides (administrators, or members with access to the project); anyone else gets 404, and signed-out visitors are sent to sign in.
  * Streams the PDF as a download with `Cache-Control: no-store`. Nothing is stored and there is no public link.
* `record_certificate_download(approval)` logs `approval.certificate_downloaded` (Red Cherry only) for every download, and refuses records the caller cannot see.
* **Content:**
  * Distinct titles: client approval, client approval recorded by Red Cherry (with channel, contact, received time and evidence), website approval (with the exact preview address and deployment reference), and Red Cherry internal approval, which states that it is not client approval.
  * Times are shown in New Zealand time with the UTC instant.
  * Includes the full SHA-256 checksums of the approved files, the checklist answers with N/A reasons, the declaration and its wording version, the certificate ID (the approval ID) and a SHA-256 *record fingerprint* of the certificate's contents.
* Built with `pdf-lib` and `@pdf-lib/fontkit`, using the embedded DejaVu Sans font (free licence in `assets/fonts/`) so te reo Māori macrons print correctly.

## Enhancement E4a — Action Centre (migration 037)
* The Action Centre (`/admin/actions`) is built on every load from live records. Nothing is copied into a separate task list.
  * **Categories:** job requests submitted or under review; open feedback (submitted, acknowledged or in progress, including client additions); proofs with changes requested; selected concepts still to develop; approved artwork without final files; approved websites not yet launched; client-uploaded brand assets awaiting a check; unpublished proofs; undelivered emails.
  * An item leaves the list only when its business record changes (for example, the feedback is resolved or the final files are sent).
* `admin_action_reads (admin_id, item_key, seen_at)` stores each administrator's own "seen" markers.
  * An item is **New** when it has no marker, or when the record changed after it was seen (for example, the client added to their feedback).
  * **Reading is not completing:** marking an item as seen only removes the highlight.
  * Writes go only through `mark_actions_seen(keys)` (administrators only; keys are validated; at most 500 per call). RLS lets each administrator read only their own markers, and clients see none.
* The administrator menu is now a sidebar in six groups (Today, Clients, Work, Reviews, Set-up, System). On phones and tablets it becomes a collapsible menu.
* Clients: the dashboard's attention list is now titled **Your actions**. It covers proofs to review or approve, concept choices and requests needing information. It runs as the client, so RLS limits it to their own organisation and projects.

## Enhancement E4b — onboarding checklists (migration 038)
* Administrators build reusable **checklist templates** (`onboarding_templates`, `onboarding_template_items`).
  * Each item is a task, an upload or a confirmation, and is marked required or optional.
  * Every upload item names the Brand Hub section its file goes into.
  * Templates are visible only to administrators (RLS). Templates are seeded with one starter: "New client welcome".
* `assign_onboarding(org, template)` (administrators only) copies the template's items into `organisation_onboarding` and `organisation_onboarding_tasks`.
  * Later edits to the template don't change a list already given to a client.
  * An organisation can have only one open list at a time.
  * If the list has upload items and the client has no brand profile, a default profile is created.
  * The client's active managers are emailed (`client_onboarding_assigned`).
* Members of the organisation can read their own list (RLS). Only its managers, or an administrator, can change it, and only through `update_onboarding_task`.
  * A task can be done, open again, or marked not applicable. Only optional tasks can be marked not applicable.
  * An upload task can be marked done only with a file that is in the client's own Brand Hub (`invalid_brand_asset`, `upload_required`). The portal's upload button adds the file through `add_brand_asset`, so it gets the usual scan, private storage and Red Cherry check.
  * When every task is done or not applicable, the list is marked complete and administrators are emailed once (`admin_onboarding_completed`). Reopening a task clears completion.
  * Every change is logged as `onboarding.*` in `activity_events`.
* The checklist never blocks job requests or projects: no other function reads it.
* Clients see the list at **Getting started** (`/onboarding`), and in *Your actions* while tasks are open. Administrators manage templates at `/admin/onboarding`, and give out and follow each client's list on the client's page.

## Enhancement E4c — storage dashboard and warnings (migration 039)
* **Source of the figures:** the storage service's own object table (`storage.objects`, the size actually stored), matched to `project_files` and to `file_preview_pages`.
  * Each stored object is counted once. A file reused in another request (`job_request_file_references`), a version or the Brand Hub points at the same object, so it is not counted again.
  * PDF page previews are counted as their own category. Objects with no portal record are shown as "unlinked".
  * The page also shows the total of the portal's own file records, for comparison.
* `admin_storage_usage()` (administrators only) returns:
  * the total and object count;
  * usage by client, by type of file, and for the 50 largest projects;
  * the warnings currently raised;
  * 30 days of history.
* `storage_cleanup_candidates()` (administrators only) is **read-only**. It lists:
  * unlinked objects older than a day;
  * uploads started more than a day ago and never finished;
  * rejected or removed files whose bytes are still stored.

  A file is never listed if it is approval evidence (`artwork_approval_files`, `artwork_approvals.evidence_file_id`), part of an artwork version, a delivered final file or a Brand Hub file. **Nothing is deleted automatically**, and the page has no delete button.
* **Allowance:** `app_settings.storage_allowance_bytes` (default 100 GB, the Supabase Pro allowance). Administrators change it with `set_storage_allowance` (1 GB to 100 TB; logged). Changing it does not change the Supabase plan.
* **Daily snapshot and warnings:** `take_storage_snapshot()` runs from `pg_cron` every day at 14:15 UTC (02:15 New Zealand standard time). It can also be called by the service role, and by no one else.
  * It writes one `storage_snapshots` row per New Zealand day.
  * It raises the 70 / 85 / 95 % warnings in `storage_alerts`. Each warning is emailed to administrators once (`admin_storage_warning`). When several levels are crossed at once, a single email covers the highest one.
  * A warning is cleared when usage falls back below its level, so it can be sent again only after a new rise.
  * Snapshots and warnings are readable only by administrators (RLS).
* Emails queued by the scheduled job go out on the next outbox dispatch, which needs the scheduled dispatcher in production (see `docs/deployment.md`).

## Enhancement E4d — review reminders (migration 040, decision F5)
* **Schedule:**
  * `organisations.reminders_enabled` and `organisations.reminder_steps` hold the client's usual schedule (default `{0,3,7}`: on the review date, then 3 and 7 days late; at most three steps, each 0 to 30 days).
  * `proof_packages.reminder_steps` overrides it for one proof (null = use the client's), and `proof_packages.reminders_paused` pauses it.
  * These change only through `set_organisation_reminders` and `set_proof_reminders` (administrators only; logged). Clients have no write grant on these columns.
* **The job:** `run_review_reminders()` runs from `pg_cron` every hour at :07. Only the service role can call it, and only the scheduled job does in production.
  * It works in New Zealand dates and sends only between 09:00 and 17:59 NZ time.
  * For each published version still awaiting review with a requested review date, it locks the version, re-checks eligibility (`private.reminder_block`), and handles the latest step that has fallen due.
  * Each step is a durable row in `proof_reminders`, with a unique index on (version, step), so a step can never be sent twice, even if two runs overlap.
  * Earlier steps that were missed (for example, a review date set in the past) are recorded as `skipped_later_step`, not sent.
  * If no one can receive the reminder, the step is recorded as `skipped_no_recipients`.
* **Stops:** reminders stop when the version is approved, changes are requested, or a newer version is published (the old one is superseded). They also stop when the proof is paused, reminders are switched off for the client, the project is on hold or closed, or the organisation is archived.
  * A Red Cherry internal approval does **not** stop them while client sign-off is required, because the version stays "awaiting review".
* **Recipients (F5):** the proof's chosen reviewers, or everyone with access to the project.
  * Only active people with active memberships are included, and never Red Cherry staff.
  * Designated approvers (an active approval permission) get `client_approval_reminder`; everyone else gets `client_review_reminder`.
  * Eligibility is evaluated at send time, so deactivated people and revoked approvers are skipped.
* **Sending by hand:** `send_review_reminder_now(package)` (administrators only) works even while scheduled reminders are paused. It is refused if the proof isn't awaiting review, the project is paused, or a manual reminder went out in the last hour.
* **History:** `proof_reminders` is append-only (no update, delete or truncate, even for the service role). Only administrators can read it (RLS). It appears on the admin proof page, and each send is logged as `proof.reminder_sent`.
* Fixed while adding this: email dates such as "feedback requested by" showed the following day during NZ daylight time. They are now formatted as calendar dates.

## Enhancement E4e — bulk downloads (no migration)
* **Download all as ZIP** appears on a project's files when the person can download two or more files. Clients and Red Cherry both have it.
* `POST /api/projects/:id/bundle {fileIds}` (`src/lib/files/bundle.ts`) checks **every file one by one**:
  * The rows are looked up **as the user** (RLS), so files from another organisation or project, unreleased files and anything not shared with them simply don't exist for them.
  * On top of that, a client bundle never includes a Red Cherry working file or an unshared file, even if a row were visible.
  * Only scanned, released files (`available` + `clean`) are included. Red Cherry's own bundles may include internal files.
  * Each included file gets a 10-minute signed link and is recorded through `record_file_download` (`file.downloaded` in the audit log), exactly like a single download.
* The **browser** fetches the signed links and builds the ZIP with `fflate`, storing the files without recompressing them.
  * The ZIP includes `MANIFEST.txt`, listing the project, the part number and each file's name, size and SHA-256.
  * Repeated names are renamed ("name (2).pdf"), and path characters are removed.
  * No file bytes pass through or are stored by the portal. The temporary in-browser copy is released 30 seconds after the save starts.
* **Limits:**
  * Each ZIP holds at most 500 MB or 200 files; larger selections are split into numbered parts.
  * One request covers at most 2 GB or 500 files. Beyond that the person is asked to choose fewer files.
  * If the browser cannot build the ZIP (for example, low memory on an older phone), it offers the files one by one instead.
* **Not built yet (needs the worker server, decision F6):** background ZIPs prepared on the server for very large selections, with an emailed link. Until the worker is deployed, the browser method above is the only bulk download.

## Previews for every file icon (migrations 20261213000100, 20261214000100)

* **What opens:** clicking a file icon anywhere in the portal opens `/files/:id/view` in a new tab. The page checks the file as the signed-in user (RLS), so someone who cannot see the file gets a 404.
  * JPG, PNG and WEBP are shown as the image itself through `/api/files/:id/preview` (short-lived signed link).
  * TXT and CSV: the server reads the first 256 KB and shows it as escaped text or a table (up to 500 rows). Nothing in the file is run or rendered as HTML.
  * PDF, AI, EPS, SVG, GIF, TIFF, BMP, HEIC/HEIF and PSD are shown as PNG pages the scan worker makes. The original file is never rendered in the browser.
  * Office, InDesign, Figma, Sketch, XD, Affinity, CorelDRAW, fonts, video and archives have no preview. The icon is plain and the file is downloaded as before.
* **Worker queue:** `claim_files_for_preview` now queues every released file with one of the rendered extensions, not only proof PDFs. The list matches `RENDERED_EXTENSIONS` in `src/lib/scanning/previews.ts`, and a unit test checks that they agree.
* **Converters:** the worker checks the file's real signature and only uses a converter when the name and signature agree; anything else is marked `unsupported`.
  * poppler: PDF, and AI files saved with PDF compatibility.
  * Ghostscript with `-dSAFER`: EPS, and PostScript-based AI. A test confirms that a PostScript file cannot read local files.
  * `rsvg-convert`: SVG.
  * ImageMagick: GIF, TIFF, BMP, HEIC and PSD, with the coder forced from the signature and resource limits applied.
  Only the first page or frame of non-PDF files is shown.
* **Deployment note:** the worker image adds `ghostscript`, `rsvg-convert`, `font-dejavu`, `imagemagick`, `imagemagick-heic` and `imagemagick-tiff`. These Alpine package names could not be checked from the development environment, so the image build runs a self-check and fails if any converter or ImageMagick coder is missing.
