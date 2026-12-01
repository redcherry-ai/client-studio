# Stage 1 — Foundation & Security: completion report

Date: 30 November 2026 · Environment: local Supabase (Postgres 17, Auth, Storage, Mailpit) + Next.js 16.4 production build. **No paid services were provisioned and nothing was deployed.** All test data is fictional.

## Milestones delivered

| # | Milestone | Status |
|---|---|---|
| M0 | Repository, Next.js 16 + TypeScript + Tailwind 4, Supabase CLI config (sign-ups off, 100 MB, MFA, password policy) | ✅ |
| M1 | Schema for all 17 specified tables (+ `approval_declarations`, `private.invitation_tokens`), RLS on every table, guard triggers, audit trail, approval + outbox + invitation functions, private storage buckets and policies | ✅ |
| M2 | Automated security suite against the real Auth/REST/Storage APIs with two unrelated demo organisations | ✅ 97 tests |
| M3 | Authentication: sign in, sign out, password reset, invitation acceptance, optional TOTP MFA with step-up, session refresh proxy | ✅ |
| M4 | Admin: organisations, invitations (send/resend/revoke), roles, remove access, deactivate/reactivate accounts, grant/revoke approver authority (org-wide or per project), email delivery monitor + retry, audit log | ✅ |
| M5 | Basic dashboards: admin overview with client/project/status filters; client dashboard (attention, active projects, recent artwork, discussion, approvals) | ✅ |
| M6 | Notification outbox dispatcher (immediate + scheduled), invitation email, approval email template | ✅ |
| M7 | Documentation (architecture, database, permission matrix, privacy, deployment) | ✅ |

## Test evidence (full logs in `docs/evidence/`)

| Check | Result |
|---|---|
| Security + unit tests (Vitest) | **115 passed / 0 failed** — `vitest-security-and-unit.txt` |
| End-to-end browser journeys (Playwright, Chromium) | **7 passed / 0 failed** — `playwright-e2e.txt` |
| Database lint (`supabase db lint`) | No schema errors — `db-lint.txt` |
| TypeScript / ESLint / `npm audit --omit=dev` | 0 errors / 0 problems / 0 vulnerabilities — `static-checks.txt` |
| Production build | ✅ |
| Mobile layout (iPhone 13 viewport) | No horizontal overflow on any page |

### What the security suite proves
* **Registration:** anonymous sign-up is rejected; anonymous users can read no table and call no privileged function.
* **Tenant isolation:** for all 13 tenant tables, a Bravo user sees no Alpha rows and vice versa; cross-tenant writes fail; composite FKs reject cross-tenant re-parenting even for the service role.
* **Role scoping:** managers see all their org's projects, contributors only assigned ones; contributors cannot create job requests; drafts proofs, internal notes, outbox and invitations are hidden from clients.
* **Escalation:** clients cannot set `is_admin`, change email/status/role/membership, grant approval authority, insert approvals, publish artwork, release files, write audit/outbox, or reach the `private` schema. Invitation token hashes are unreachable even for admins/service role via the API.
* **Invitations:** admin-only; no token stored in the outbox; role fixed by invitation; single use; wrong-user, expired, revoked, rotated-on-resend and malformed tokens all rejected uniformly.
* **Approvals:** manager-without-permission, contributor, other-org approver and out-of-scope project approver all refused; confirmation, current declaration and idempotency key required; idempotent retries; audit event + admin email queued; record immutable even for the service role; superseded/draft/unscanned versions refused; revoked, deactivated-membership, deactivated-account and archived-organisation approvers refused.
* **Storage:** buckets private at 100 MB; uploads only into the user's own registered quarantine slot; no overwrite, no read/list/sign by clients; > 100 MB rejected by the storage layer and by the database.
* **Sessions:** deactivation removes access immediately for a still-valid token; once MFA is enrolled an `aal1` session sees nothing until the second factor is verified.
* **Outbox:** de-duplication, exponential back-off, dead-lettering, delivery records visible to admins, admin-only retry, and no double claims under concurrent workers.

### Browser journeys (Playwright)
1. Signed-out access redirects to sign-in; no sign-up link. 2. Generic error for wrong password. 3. Admin creates a client → invites → **real email in the local mail catcher** → invitee sets password → lands on dashboard; link single-use; client gets 404 on `/admin`; admin grants approver; audit log shows it. 4. Tenant isolation and contributor scoping in the UI. 5. Deactivation cuts off an active session and blocks sign-in. 6. Password reset by email. 7. MFA enrolment, then code required at sign-in (wrong code rejected; bypass attempt redirected).

## Deviations / interpretations (please confirm)
1. **Client Manager visibility:** interpreted "permitted projects within their organisation" as *all* projects of their organisation; contributors see only assigned projects. Easy to narrow later.
2. **Approval sets project status to "Approved"** automatically. Admins can still move it to Completed.
3. **Red Cherry administrators are not client approvers** — approvals must come from client-side designated approvers.
4. **Account email is verified by invitation:** accounts are created only for the invited address after the emailed single-use token is presented, so no second confirmation email is sent.
5. Invitation links last **7 days**; resending issues a new link and invalidates the old one.
6. "New job request" button is visible to managers but disabled until Stage 2.

## Outstanding work

### Decisions needed from Red Cherry
* Supabase **Pro** plan (needed for 100 MB uploads), Vercel plan (Pro for per-minute cron), Resend account + domain — none provisioned without approval.
* Malware scanning approach (recommend self-hosted ClamAV worker; alternative: third-party API — privacy trade-off).
* Make MFA **mandatory for administrators** (recommended).
* Retention periods (proposal in `privacy-and-compliance.md`), privacy officer name, privacy notice wording.
* Final logo files and brand colours (placeholder tokens in `src/app/globals.css`).

### Stage 2b — Job Tracker & Xero invoicing (agreed 1 Dec 2026)
Port of the Job Tracker artifact into an admin-only section; Xero via a free Starter app. See `implementation-plan.md`.

### Stage 2 (prerequisites now in place)
Project creation/assignment UI, job request drafting + `submit_job_request()` function with admin notification, TUS resumable uploads with progress, scan/release worker, signed-URL downloads, file listing.

### Stage 3
Proof publishing function (supersede previous, notify clients), feedback + annotated PDF upload UI, approval UI on top of the existing `approve_artwork()` function.

### Stage 4
Remaining notification templates (feedback, messages, uploads, client notifications), nonce-based CSP, app-level rate limiting, retention jobs, storage backup + restore test, independent security review (the `app-security-review` skill or an external tester), production deployment.

### Known limitations
* Deactivated users keep their current access token until it expires (≤ 1 h) but RLS denies all data access immediately; a fully server-side session revocation can be added in Stage 4.
* Local Auth rate limits are raised in `config.toml` for the test suite only; hosted projects keep Supabase defaults.
