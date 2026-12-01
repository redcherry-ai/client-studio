# Stage 2 — Projects, Job Requests & File Management: implementation plan

Covers the Stage 2 brief (spec v1.1) and the **Stage 2 Addendum — Visual Inspiration & Mood Boards (v1.2)**.
Prepared 1 Dec 2026 after re-verifying Stage 1.

## 1. Stage 1 verification (brief §2)

| Check | Result |
|---|---|
| Codebase and architecture inspected | Next.js 16 App Router; Supabase RLS as the security boundary; privileged client isolated in `server-only` modules; durable outbox. Architecture is fit for Stage 2 — **no replacement needed**. |
| Stage 1 report reviewed | `docs/stage-1-report.md` |
| Migrations and RLS inspected | 8 migrations; RLS forced on all 18 tables; `anon` has no table rights |
| Invitation-only auth works | ✅ re-run: invitation security tests + browser journey 3 |
| Admin and client roles work | ✅ re-run: tenant isolation, escalation and approval tests |
| Private storage configuration | ✅ private buckets; 50 MB bucket limit (decision #1); 100 MB capability test passes |
| Full automated suite on a fresh database (committed code only) | ✅ **170 / 170** Vitest, **9 / 9** Playwright, build OK, `supabase db lint` clean |

Uncommitted Stage 2 groundwork from before this brief arrived (a draft migration, ClamAV scan worker and tests) was set aside in a git stash while verifying. Its parts are reused below **only where they match this brief**.

### Stage 1 gaps / mismatches found (none blocking)
1. **Requirement wording conflicts with approved amendments.** The brief restates "100 MB" and "designated client approvers only" as unchanged. You approved two amendments on 1 Dec (decisions #1 and #7): 50 MB while on the Supabase Free plan, and admin-recorded off-portal approvals. **I am keeping both amendments** — please tell me if this brief is meant to reverse them. The 100 MB path stays implemented and tested.
2. **Project statuses differ** from this brief: Awaiting Information, Accepted, On Hold and Declined are missing; "Awaiting Client Feedback" is now "Awaiting Client Review"; "Awaiting Red Cherry Review" is gone → enum migration.
3. **Job-request statuses differ**: Awaiting Information is missing; "converted" should read "accepted" → enum migration.
4. **Project fields missing**: category, priority, requested vs agreed completion date, archived date.
5. **File categories / visibility**: there are no "Red Cherry Working Files (Internal)", "Client-Facing Documents" or mood-board image categories, and nothing stops an internal working file being shared.
6. **Least privilege**: clients can still insert file metadata directly (Stage 1 policy). Stage 2 replaces this with one validated upload-slot function, which checks the live bucket size limit, safe names and the category rules for the caller's role.
7. **Missing**: download auditing; cleanup of abandoned uploads; client-friendly activity events; admin alert on client messages; client notifications.
8. **Carried-over Stage 1 risks** (unchanged): hosting not provisioned (Free plan has no backups); deactivated tokens live ≤ 1 h but read no data; admin MFA optional.

## 2. Design decisions (defaults — say if you want any changed)

| Topic | Decision |
|---|---|
| Project statuses | Add `awaiting_information`, `accepted`, `on_hold`, `declined`; rename `awaiting_client_feedback` → `awaiting_client_review`. `awaiting_review` is retired: existing rows move to `new_request` and the value is hidden. **Stage 2 selectable:** New Request, Awaiting Information, Accepted, In Progress, On Hold, Completed, Declined, Archived. **Reserved for Stage 3** (database refuses them from the admin UI): Awaiting Client Review, Changes Requested, Awaiting Final Approval, Approved. |
| Job-request statuses | Draft · Submitted · Under review · Awaiting Information · Accepted · Declined · Withdrawn. Kept separate from project status. |
| Categories | Editable `project_categories` table (admin-managed), seeded with the 8 listed. Used by requests and projects. |
| Priority | Low · Normal · High · Urgent. |
| Dates | Projects: `requested_completion_date` (from the client) and `agreed_completion_date` (set by Red Cherry; replaces `deadline`). Submitting a request never implies an agreed date or cost — the confirmation screen says so. |
| Accepting a request | One transactional function: row lock + `unique (projects.source_job_request_id)`. Repeating the action returns the same project. The original request, its files and its mood board are preserved and linked. |
| Request thread | `job_request_updates` (append-only): Red Cherry's information requests, client replies/addenda, decisions and mood-board revisions. After submission the request is locked; changes become auditable addenda. |
| Submitted snapshot | At submission the full request (and mood board) is frozen into `submitted_snapshot`. Later edits never overwrite it. |
| File categories | Client Source Files · Red Cherry Working Files (**always internal** — database constraint) · Client-Facing Documents · Design Proofs (Stage 3) · Feedback Attachments (Stage 3) · Final Deliverables · plus internal kinds for request attachments, message attachments and mood-board images. |
| Visibility | Internal only / shared with project members. Changed only by admins through a function, which refuses to share working files, records the change and notifies clients when documents become available. Clients cannot change visibility. |
| Uploads | Browser → Supabase Storage **TUS resumable** (6 MB chunks, automatic retry and resume) into the user's own quarantine slot → `complete_upload` → **ClamAV** scan worker → released to `project-files`. Admin uploads are scanned too. |
| Abandoned uploads | Slots never completed within 24 h are marked deleted and their partial objects removed. Users can remove an attachment from a draft before submitting. |
| Downloads | Existing `/api/files/:id/download` (RLS check → 60 s signed link, forced download) plus a **download audit event**. Revoking access stops new links immediately; an already-issued link works until it expires (≤ 60 s) — documented. |
| Image previews (mood boards) | JPG/PNG/WEBP only. The scan worker verifies the file's real format (magic bytes) and stores it with a fixed image content type. Previews use a short-lived signed link rendered only in `<img>`. SVG and other active content are never previewed. |
| External inspiration links | `http(s)` only, ≤ 2,000 characters, shown as plain links (`rel="noopener noreferrer nofollow"`, opens in a new tab). Never fetched, embedded or downloaded by the portal. |
| Mood board after submission | Items can be added or amended. Removed items are soft-deleted (kept for Red Cherry). "Send changes to Red Cherry" records a revision snapshot and emails the admin. Admin view highlights items added or changed since submission. A mood-board change never alters project status or approvals. |
| Discussion | Existing `project_messages` table plus attachment references. Admin alerted on client messages. Internal notes remain a separate admin-only table. |
| Notifications | Admin: new request (includes mood-board summary), info reply, client upload, client message, mood-board change. Client: request accepted / declined / more information needed, project created, client-facing documents available. All go through the outbox, de-duplicated, branded, linking to the portal; no attachments. |

## 3. Data model changes
* `project_categories` (new) · `projects` + category, priority, requested/agreed dates, archived_at, `source_job_request_id` (unique), `last_activity_at`.
* `job_requests` + category, intended_use, additional_notes, briefing_method (`written` / `moodboard` / `both`), creative-direction fields (preferred colours, colours to avoid, style keywords, typography / aesthetic, desired feeling, dislikes), `submitted_snapshot`, decision fields.
* `job_request_updates` (new, append-only).
* `project_moodboards`, `moodboard_items`, `moodboard_revisions` (new) — as specified in the addendum, plus `removed_at` (soft delete) and `submitted_at`.
* `project_files` + upload/scan lifecycle columns; new categories; visibility rules; image-type rules.
* `project_messages` + optional attachment reference (`project_files.message_id` already exists).

## 4. Milestones (brief §14), each closed only when its tests pass
| # | Milestone | Includes | Acceptance tests |
|---|---|---|---|
| **M1 ✅** | **Database & project model** (done 1 Dec — 31 new tests; 201 total pass) | Enum migration; all tables and columns above; RLS / grants; workflow functions (submit, accept, decline, request info, reply, upload slot, complete, cancel, scan results, visibility, download audit, cleanup, mood-board changes); status guard; notification triggers; seed of categories | Security suite extended: cross-tenant reads/writes on every new table, request-ID tampering, double-accept, reserved statuses, visibility authorisation, working files never client-visible, internal notes, mood-board isolation |
| M2 | Job request system | Step-by-step form: A info → B brief method (written / mood board / both) → C files → D review & submit; drafts; confirmation; admin New Job Requests area (filters, sort, attachment count) with Accept / Request info / Decline; client reply flow | Browser: three briefing methods with fictitious requests; draft save/reopen; submit → admin email |
| M3 | Project dashboards | Admin projects list (filters: client, status, category, priority, deadline; search; recent activity) + create/edit/archive/reopen/members; client dashboard (active / completed / archived, required action, recent files); project page (overview, Files, Discussion, Activity) | Browser + RLS tests |
| M4 | Secure file management | TUS uploader component (progress, retry, remove), file list with icons/sizes/groups, visibility controls, ClamAV worker + deployment files, image previews | Upload → scan → download; EICAR rejected; oversize/unsupported rejected; interrupted upload resumes; abandoned cleanup |
| M5 | Discussions & activity | Messages with attachments; internal notes UI; client-appropriate activity history | Browser + RLS tests |
| M6 | Notifications & testing | Templates for every Stage 2 event; full functional + security pass; report | Brief §13 list + addendum §11 list, each mapped to an executed test |

**Scanning in this workspace:** the official ClamAV image (with bundled virus definitions) runs locally, so tests use a real scanner, including the standard EICAR test file. The ClamAV update server is blocked here, so local definitions may be days old; production runs `freshclam`.

## 5. Not in Stage 2
Proof versioning, artwork feedback, formal approval UI (Stage 3); full-text search of files; Job Tracker / Xero (Stage 2b).

## Progress log
* **M1 complete (1 Dec 2026).** Migrations 009–011; `tests/security/stage2-model.test.ts` (31 tests). The full suite of 201 tests passes, plus 9 browser journeys. Stage 1 file tests were moved onto the new validated upload function, because clients can no longer insert file records directly.
  * Mutation check: removing the reserved-status guard made its test fail, as intended.
  * Removing the one-project-per-request unique key did **not** fail the concurrent double-accept test, because the row lock in `accept_job_request` also serialises it. The test proves the guarantee overall, not each layer separately.
* Next: M2 (job request form and admin request area) together with M4's upload components, which the form needs.
* **M2 complete (1 Dec 2026)**, together with the upload half of M4:
  * step-by-step request form (A details → B briefing method + creative direction + mood-board builder → C files → D review & submit), drafts and reopening, a confirmation that makes no promise of acceptance, price or date, and a client reply flow;
  * admin New Job Requests list (filter: status / client / category; sort: newest / oldest / requested deadline; attachment counts) and a request page with Creative Brief & Inspiration, enlargeable mood board, files, history, Accept / Request information / Decline;
  * TUS resumable uploader (progress, automatic and manual retry/resume, cancel, remove); ClamAV worker with image magic-byte checks; safe image previews; download audit; branded emails for all Stage 2 events.
  * Tests: `tests/e2e/stage2-requests.spec.ts` (8 journeys: written, mood-board and both briefing methods, validation, admin processing, post-submission mood-board change, accept + decline, cross-organisation access). Full suite: 217 automated + 17 browser tests pass.
  * Defects found by these tests and fixed: (1) the chosen briefing method was lost if the page reloaded before saving; (2) the client's reply confirmation disappeared together with the "needs information" panel; (3) a flaky outbox test, caused by test emails accumulating in the queue.
* Next: M3 (admin and client project dashboards, project page, "Waiting on" marker), then M5 (discussion and activity UI).
* **M3–M6 complete (1 Dec 2026).** Project dashboards, project page, discussion, activity, Waiting-on marker, notifications, scan-host deployment files. Final results: 226 automated + 23 browser journeys pass. See `stage-2-report.md`.
