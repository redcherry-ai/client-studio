# Stage 2 — Projects, Job Requests & File Management: completion report

**Date:** 1 December 2026.
**Scope:** the Stage 2 brief (spec v1.1) and the Visual Inspiration & Mood Boards addendum (v1.2), with the approved amendments in [`decisions.md`](decisions.md) (#1/#22: 50 MB on the Free plan; #7: admin-recorded approvals; #23: "Awaiting Red Cherry Review" retired and replaced by a "Waiting on" marker).
**Environment:** local Supabase (Postgres 17, Auth, Storage, Mailpit), real ClamAV (official image, bundled virus definitions), Next.js 16.4 production build.
**Data:** fictional organisations and projects only. Nothing deployed and no paid services provisioned.
**Status:** Stage 2 is complete and tested. **Not production-ready** — see §7. I have not started Stage 3.

Every "✅" was confirmed by a test that was **executed and passed** on 1 Dec 2026; logs are in [`evidence/`](evidence/).

---

## 1. Definition of Stage 2 complete (brief §15)

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Client logs in and submits a new design request | ✅ | e2e `stage2-requests` 1–3 |
| 2 | Attaches supporting files up to the per-file limit | ✅ | Resumable uploads + scan (e2e 1, 2); limit enforced at registration, storage and DB (`stage2-model`). **100 MB capability** proven by the Stage 1 test; **runs at 50 MB** until the Supabase Pro upgrade (decisions #1, #22) |
| 3 | Red Cherry receives an immediate job-request notification | ✅ | Real email delivered to the local mail catcher (e2e 1, 2); queued in the same transaction as the submission |
| 4 | Admin reviews the request and attachments | ✅ | e2e 5 (Creative Brief & Inspiration, mood board enlarge, files, history) |
| 5 | Admin accepts and creates a project | ✅ | e2e 7; `stage2-model`: three **concurrent** accepts produce exactly one project |
| 6 | Client sees the project in their dashboard | ✅ | e2e `stage2-projects` 1 |
| 7 | Red Cherry updates the project status | ✅ | `stage2-projects` 2 (client history shows it); Stage 3 statuses refused |
| 8 | Red Cherry uploads and shares files securely | ✅ | `stage2-projects` 3 (scanned; shared vs internal vs working files) |
| 9 | Clients download only authorised files | ✅ | `stage2-projects` 3, `stage2-requests` 8, `stage1-audit`, `stage2-model` |
| 10 | Clients and admins exchange discussion messages | ✅ | `stage2-projects` 4 (with a scanned attachment) |
| 11 | Internal files and notes stay private | ✅ | `stage2-projects` 3 and 5; `stage2-model` |
| 12 | Project history records important events | ✅ | Client-visible activity (created, accepted, status, files, mood board); admin-only events (downloads, edits) |
| 13 | Cross-client security tests pass | ✅ | 226 / 226 |
| 14 | Upload and download failures handled safely | ✅ | Interrupted upload resumes; abandoned uploads cleaned up; failed and unscanned files never downloadable; infected and disguised files rejected |
| 15 | Compatible with the planned Stage 3 proofing | ✅ | Proof / feedback categories, `artwork_versions`, approval functions and Stage 3 statuses are in place but deliberately not exposed. The project page reserves a "Artwork proofs" area with no controls. |

## 2. Mood board addendum acceptance (§11)

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Choose Written, Mood Board or Both | ✅ | e2e 1–3 |
| 2 | Visual-only needs no long description | ✅ | e2e 2; `stage2-model` |
| 3 | Upload inspiration images | ✅ | e2e 2 (real PNGs, scanned, previewed) |
| 4 | Reorder images | ✅ | Accessible "Earlier / Later" buttons (e2e 2) plus drag-and-drop; database `reorder_moodboard_items` |
| 5 | Notes on individual items | ✅ | e2e 2 (likes / avoid / caption) |
| 6 | Save and reopen a draft board | ✅ | e2e 2 |
| 7 | Board stays linked to the resulting project | ✅ | `stage2-model`; shown on admin and client project pages |
| 8 | Red Cherry sees the board beside the brief | ✅ | e2e 5 |
| 9 | Post-submission changes recorded and notified | ✅ | e2e 6 (revision + email + "New since submission"); the original snapshot is kept |
| 10 | No access to another client's board or images | ✅ | e2e 8; `stage2-model` |
| 11 | Safe private image previews | ✅ | e2e 2 (image loads), e2e 8 (other organisation gets 404); magic-byte check (unit) |
| 12 | Written-only requests still work | ✅ | e2e 1; `stage2-model` |

## 3. Completed features
**Clients**
* Step-by-step request form: project information → "How would you like to share your ideas?" (written / mood board / both, plus optional creative direction) → supporting files → review & submit.
  * Drafts save at each step, and the briefing choice saves instantly.
  * Missing items are listed with links to the right step.
  * The confirmation makes no promise of acceptance, price or date.
* Request page: updates thread, reply / addendum, extra files, mood board with "Send changes to Red Cherry", link to the project once accepted.
* Dashboard:
  * work needing attention (including requests waiting on information);
  * active projects with last update, required action and dates;
  * recently added files, discussion updates;
  * completed and archived projects listed separately.
* Projects list with title search, category filter and Active / Completed / Archived views.
* Project page: overview, Files & Approvals (grouped files, uploads, secure downloads; space reserved for proofs), mood board, discussion, recent activity.

**Red Cherry**
* New Job Requests list: filter by status, client and category; sort by newest, oldest or requested deadline; attachment counts.
* Request page: Creative Brief & Inspiration (enlargeable mood board, removed items, changes highlighted), files, history; Mark under review / Accept / Request more information / Decline.
* Projects list:
  * search; filters for client, status, category, priority and deadline (overdue / within 7 days / none);
  * sort by recent activity, deadline or priority;
  * columns for assigned admin, requested and agreed dates, last activity, Outstanding action + **Waiting on** marker.
* Create a project directly. Project page:
  * edit details, status (Stage 2 statuses only), priority and dates; archive and reopen;
  * assign contributors;
  * upload with type + visibility, share / make internal;
  * mood board, discussion, **internal notes**, full activity log.
* Dashboard adds a recent-activity panel and links to outstanding work.

**Platform**
* TUS resumable uploader (progress, retry and resume, cancel, remove).
* ClamAV scan worker (size, hash, magic bytes, abandoned-upload cleanup, prompts immediate email).
* Safe image previews; download auditing.
* `scripts/dev-up.sh` for local setup; scan-host deployment files.

## 4. Database changes and migrations
| Migration | Contents |
|---|---|
| `20261203000100_stage2_enums` | New project statuses (Awaiting Information, Accepted, On Hold, Declined; Awaiting Client Feedback → Awaiting Client Review). Request statuses (Awaiting Information; converted → accepted). File categories (working_file, client_document, moodboard_image). Priority, briefing method, mood-board and request-update types. |
| `20261203000200_stage2_model` | `project_categories` (8 seeded, editable). Project fields: category, priority, requested/agreed dates, archived_at, source request, last activity. Request fields (category, intended use, notes, briefing method, creative direction, snapshot, decision). `job_request_updates`; `project_moodboards`, `moodboard_items`, `moodboard_revisions`. File lifecycle columns; working-file and raster-image constraints. Direct client file inserts and admin direct-to-released uploads removed. RLS and grants. |
| `20261203000300_stage2_workflows` | Submit / info / reply / accept / decline / under-review; upload slot / complete / remove / visibility / download audit / scan claim + result / abandoned cleanup; reserved-status guard; archive dates; last activity; project-created and status events; message alert; mood-board reorder and revisions; notification helpers. |
| `20261203000400_stage2_message_attachments` | `post_project_message()`: idempotent, links the author's own scanned attachments. |
| `20261203000500_stage2_admin_quarantine_upload` | Admins upload through quarantine (bug found by browser test 3; fixed and covered by a new API test). |

All 13 migrations rebuild a fresh database; `supabase db lint`: no errors.

## 5. New routes and components
**Client routes**
* `/requests`
* `/requests/new`
* `/requests/[id]/edit?step=details|brief|files|review`
* `/requests/[id]`
* `/projects`
* `/projects/[id]`

**Admin routes**
* `/admin/requests`
* `/admin/requests/[id]`
* `/admin/projects`
* `/admin/projects/new`
* `/admin/projects/[id]`

**API routes**
* `/api/files/[id]/preview`
* `/api/files/[id]/download` (now audited)

**Components**
* `file-uploader`
* `file-icon`
* `moodboard-builder` (grid, notes, reorder, lightbox, change markers, send changes)
* `project-files`
* `discussion`
* `activity-list`
* `requests` (status badge, stepper, attachment list, brief summary, thread)
* `states` (loading / error)

**Libraries**
* `lib/requests.ts`
* `lib/projects.ts` ("Waiting on", activity wording)
* `lib/scanning/*`
* `lib/notifications/{templates,kick}.ts`

**Worker:** `workers/scan-worker.ts` (+ `Dockerfile`, `deploy/scan-host.compose.yml`).

## 6. Email events implemented
| To | Event | Template |
|---|---|---|
| Admin (immediate) | New job request (with mood-board item and attachment counts) | `admin_new_job_request` |
| Admin | Client reply / addendum | `admin_request_reply` |
| Admin | Client upload released by the scan | `admin_client_upload` |
| Admin | Upload rejected (virus / disguised file) | `admin_upload_rejected` |
| Admin | Client discussion message | `admin_client_message` |
| Admin | Mood board changed after submission | `admin_moodboard_changed` |
| Client | More information requested | `client_request_info` |
| Client | Request accepted | `client_request_accepted` |
| Client | Request declined (with optional note) | `client_request_declined` |
| Client | Project created (other managers; the requester gets "accepted") | `client_project_created` |
| Client | Client-facing document / deliverable available | `client_documents_available` |

How they're sent:
* All emails are branded, name the request or project and the action needed, and link to the portal. There are no attachments, and HTML is escaped (unit-tested).
* Each event is queued once (de-duplication) and dispatched straight after the triggering action, or after a scan result.
* Every delivery attempt is recorded. Failures are retried with increasing delays and shown to admins (Stage 1 outbox).

## 7. Test results (executed 1 Dec 2026)
| Suite | Result |
|---|---|
| Vitest: API-level security (two organisations) + unit tests | **226 passed / 0 failed** (14 files; `stage2-model` 33, `stage1-audit` 33, `tenant-isolation` 45, `approvals` 22, `privilege-escalation` 13, `storage-sessions-outbox` 12, `invitations` 10, unit 58) |
| Playwright: browser journeys on the production build, real ClamAV and real emails | **23 passed / 0 failed** (Stage 1: 9 · `stage2-requests`: 8 · `stage2-projects`: 6) + setup step |
| ESLint · TypeScript · `npm audit --omit=dev` · `next build` | 0 · 0 · 0 vulnerabilities · success |
| `supabase db lint` | no errors |
| Secret exposure scan | no secret values in the browser bundle or git history |
| Mobile (iPhone 13) | no horizontal overflow on any new page |

### Upload and download testing
* **Resumable uploads:**
  * 2-chunk TUS uploads through the browser and the API;
  * a 13 MB upload **interrupted after its first chunk resumes** from at least 6 MB and arrives byte-identical;
  * uploads into someone else's slot are refused.
* **Scanning:**
  * clean files are released, hashed, and their quarantine copy deleted;
  * the **EICAR test virus** is rejected, deleted, never downloadable, and admins are alerted;
  * text disguised as `.png` is rejected by the magic-byte check;
  * with the scanner down, nothing is released, and the file is rejected after 5 failed attempts.
* **Failures:** completing without bytes gives a clear error and a non-downloadable record; abandoned slots are cleaned up; unsupported (`.exe`, `.html`, `.svg` for mood boards) and oversize files are rejected in the browser and the database.
* **Downloads:**
  * 303 to a 60-second signed URL with `Content-Disposition: attachment`;
  * other organisations, unassigned contributors, internal files and unscanned files all get "not found";
  * downloads are audited, and the audit is visible to admins only.

### Security test results (brief §13)
| Requirement | Result |
|---|---|
| Clients cannot read other organisations' projects | ✅ API (13 tables) + browser (search, 404s) |
| Cannot submit job requests for another organisation | ✅ |
| Cannot upload to unauthorised projects | ✅ (other organisation, unassigned project, closed project) |
| Cannot download internal-only files | ✅ (internal documents, working files) |
| Cannot access another organisation's file URLs | ✅ (download and preview routes 404; storage direct access refused) |
| Contributors cannot perform admin actions | ✅ (accept / decline / info / visibility / project edit / categories) |
| Submitted requests cannot be tampered with by changing IDs | ✅ |
| Accepting twice does not create duplicate projects | ✅ (three concurrent accepts) |
| Failed uploads do not create downloadable records | ✅ |
| Unsupported or oversized files rejected | ✅ |
| Unscanned / quarantined files inaccessible | ✅ |
| Visibility changes require authorisation | ✅ |
| Internal notes cannot be retrieved by clients | ✅ (API and rendered page) |
| Account deactivation removes new access | ✅ (uploads and downloads) |

**Defects found by the Stage 2 tests and fixed:**
1. The briefing-method choice was lost if the page reloaded before saving.
2. The client's reply confirmation disappeared with the "needs information" panel.
3. **Admins could not upload**, because the quarantine storage rule only admitted organisation members (migration 013).
4. Emails triggered by scan results waited for the scheduled run; the worker now prompts immediate sending.
5. The immediate-send batch could be held up by a backlog; it now drains up to 500 emails.
6. A flaky outbox test and imprecise email checks in the tests.

## 8. Known defects and limitations
1. **Not production-ready.** Hosting is not provisioned. The Supabase Free plan has no backups and pauses when idle (decision #1). Real client data must wait for the Pro upgrade and backups.
2. **Scan host not deployed.** The worker runs and is tested locally, and works on the production base image (`node:22-alpine`). The full Docker image build could not finish in this workspace (no npm registry route for Docker builds); build it on the scan host or in CI. Until the scan host runs, uploads stay safely unavailable.
3. **Virus definitions here may be days old.** The ClamAV update server is blocked in this workspace. Production runs `freshclam`.
4. **Files are scanned in memory.** The worker holds each file (≤ 100 MB) in memory while scanning. Fine for a small server with ≥ 1 GB RAM; streaming is a possible later improvement.
5. **A revoked user's download link** keeps working until it expires (≤ 60 s; preview links ≤ 5 min). This is documented, as the brief requires.
6. **The "Waiting on" marker is a heuristic.** It uses status, the latest message's author and client uploads in the last 14 days; it doesn't track "seen" state.
7. **Some database rules are covered by overlapping safeguards.** Removing only the unique key does not fail the double-accept test, because the row lock also prevents duplicates.
8. **Carried over from Stage 1:**
   - admin two-step login is optional (decision #9);
   - a nonce-based CSP and app-level rate limiting are planned for Stage 4;
   - storage-object backups come in Stage 4.

## 9. Outstanding configuration requirements
* Supabase project (Sydney): Free to start; **Pro before real clients** (100 MB, backups, no pausing).
* Vercel project with `APP_URL=https://studio.redcherrymarketing.co.nz` and the environment variables in `docs/deployment.md` (now including `NEXT_PUBLIC_MAX_UPLOAD_MB`). Plus a per-minute schedule calling `/api/outbox/dispatch` (Vercel Pro cron or Supabase `pg_cron`).
* DNS for `studio.redcherrymarketing.co.nz`. Resend domain verification for `redcherrymarketing.co.nz`, merging into the existing SPF record.
* Scan host (~NZ$5–10/month) running `deploy/scan-host.compose.yml`, with `deploy/scan-worker.env`.
* Angela's admin account (`scripts/create-admin.mjs`).

## 10. Stage 3 prerequisites (ready)
* `artwork_versions` table: one published version per project; superseded versions kept.
* `artwork_feedback` table, tied to the exact published version.
* `approve_artwork()` (designated approvers) and `record_artwork_approval()` (admin-recorded, decision #7).
* Immutable approval records.
* Proof and Feedback Attachment file categories, already handled by the scan pipeline.
* Reserved Stage 3 statuses, ready to be enabled by the proof workflow.
* The reserved "Artwork proofs" area on the client project page.
* Email outbox ready for the proof-published, feedback and approval templates.

**Still to build in Stage 3** (not started):
* a proof-publishing function (publish, supersede, set status, email clients);
* proof list and version history UI;
* feedback, change-request and annotated-PDF UI;
* the approval confirmation dialog;
* the admin "record approval received outside the portal" form.
