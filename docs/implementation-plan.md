# Implementation plan

Each stage is delivered as small milestones; a milestone is complete only when its automated tests pass (`npm test`, `npm run test:e2e`). Security-relevant behaviour is implemented in the database first (RLS / functions) with tests, then the UI.

## Stage 1 — Foundation & Security ✅ (see `stage-1-report.md`)
M0 repo + config → M1 schema/RLS/storage → M2 security tests → M3 auth & invitations → M4 admin user management → M5 dashboards → M6 outbox → M7 docs.

## Stage 2 — Projects & File Management
1. Admin project CRUD, assignment of admin and contributors (`project_memberships`), status changes with audit.
2. `submit_job_request(id)` SECURITY DEFINER: draft → submitted, idempotent, outbox `admin_new_job_request` (immediate). Client confirmation screen. Tests: duplicate submits, contributor refused, cross-tenant refused.
3. Uploads: browser → Supabase Storage TUS (resumable, progress, retry) into the user's registered quarantine slot; extension allow-list; per-file 100 MB check client-side before upload.
4. Scan worker (decision: ClamAV container on a small VM / Fly.io, or approved API): verify size + SHA-256, scan, move to `project-files`, set `available` or `rejected`; notify admins of client uploads.
5. Downloads: server action checks access via RLS, then 60-second signed URL with `download=<original filename>`.
6. Tests: storage abuse cases, scan-state gating, signed URL authorisation, large-file e2e.

## Stage 3 — Artwork Feedback & Approval
1. `publish_artwork_version()`: one published version per project, supersedes previous, requires clean file, sets project status, notifies clients.
2. Files & Approvals UI: versions, downloads, feedback (comment / change request / annotated PDF), history.
3. Approval UI: deliberate "Approve artwork" → confirmation dialog showing project, filename, version and declaration → calls existing `approve_artwork()`.
4. Project Discussion UI + admin internal notes.
5. Tests: e2e approval journey, stale-version race, revoked mid-flow.

## Stage 4 — Notifications, Polish & Production
1. All remaining templates (feedback, messages, uploads, more-information requests, deliverables) with immediate admin notifications.
2. Nonce-based CSP, rate limiting, mandatory admin MFA (if approved), session revocation on deactivation.
3. Retention jobs, storage backup + restore drill, privacy notice sign-off.
4. Independent security review, staging soak test, production deployment (with approval).
