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

## Stage 2b — Job Tracker & Xero invoicing (Red Cherry admins only)
Port of the existing "Red Cherry Job Tracker" artifact into the studio. Decided 1 Dec 2026 (see `decisions.md` #14–19).
Single user (Angela): one running timer at a time. Each organisation gets an editable Xero contact link (names sometimes differ). Defaults: account 100, OUTPUT2, due 7 days. Drafts only. Tests against Xero's Demo Company. No billing data visible to clients.
Xero cost: free **Starter** plan (NZ$0, up to 5 connections; we need 1 — Red Cherry's own organisation), confirmed on developer.xero.com/pricing.

1. **Data (admin-only RLS, never client-visible):** `billing_settings` (standard rate, GST, Xero account code / tax type, payment terms, session breakdown), billing fields on `organisations` (Xero contact id, agreed rate), `time_sessions` (project, start, end, note, non-billable, created_by), `job_extras` (description, qty, unit price), billing fields on `projects` (rate override, estimate hours, waive minimum, parent project for follow-ons), `xero_invoices` (project, Xero id/number/url, totals snapshot, idempotency key). Security tests: every client role sees none of it.
2. **Billing rules (pure, unit-tested functions, identical to the tracker):** billable time summed and rounded up to the next 15 min; 1-hour minimum per job unless waived; rate precedence job → customer → standard; non-billable sessions shown but not charged; extras as separate lines; GST 15%; sessions under 30 s discarded; warning after 4 h running; follow-on jobs with no minimum.
3. **Timesheet UI (no new services):** start/stop timer (one running at a time), manual sessions, extras, estimate progress, unbilled total on the admin dashboard.
4. **Xero connection (needs Red Cherry's Xero login once):** register a Starter app; OAuth 2.0 with refresh tokens stored encrypted server-side (`private` schema, service role only); scopes limited to contacts + invoices; disconnect button; failures surfaced on the admin dashboard.
5. **Invoicing:** link/create Xero contact (search first to avoid duplicates); create **DRAFT** ACCREC invoice only (never approved or emailed by the studio); one idempotency key per job so retries cannot duplicate; audit event. Tests against Xero's demo company only.
6. **Migration:** after production go-live, import existing tracker jobs/customers (read via the artifact's data store), mapping customers → organisations.


1. `publish_artwork_version()`: one published version per project, supersedes previous, requires clean file, sets project status, notifies clients.
2. Files & Approvals UI: versions, downloads, feedback (comment / change request / annotated PDF), history.
3. Approval UI: deliberate "Approve artwork" → confirmation dialog showing project, filename, version and declaration → calls existing `approve_artwork()`.
   Admin "Record approval received outside the portal" form (channel, client contact, date received, notes, optional evidence file such as the client's email saved as PDF) → existing `record_artwork_approval()`.
4. Project Discussion UI + admin internal notes.
5. Tests: e2e approval journey, stale-version race, revoked mid-flow.

## Stage 4 — Notifications, Polish & Production
1. All remaining templates (feedback, messages, uploads, more-information requests, deliverables) with immediate admin notifications.
2. Nonce-based CSP, rate limiting, session revocation on deactivation (admin MFA stays optional — decision #9).
3. Retention jobs, storage backup + restore drill, privacy notice sign-off.
4. Pre-launch security review with the `app-security-review` skill (decision #21), staging soak test, upgrade Supabase to Pro and raise the upload limit to 100 MB, production deployment (with approval).
