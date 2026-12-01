# Red Cherry Client Studio — Stage 1 technical architecture

## 1. System overview

```
 Browser (client / Red Cherry admin)
   │  HTTPS, httpOnly session cookies (Supabase SSR), no privileged keys
   ▼
 Next.js 16 on Vercel  ─────────────────────────────────────────────┐
   proxy.ts            refresh session cookie, send signed-out users to /login
   Data Access Layer   src/lib/auth/dal.ts — verified identity, MFA step-up, requireAdmin()
   Server Components   read data AS THE USER (publishable key + user JWT ⇒ RLS applies)
   Server Actions      re-check identity + role, validate input (zod), write AS THE USER
   Privileged module   src/lib/supabase/admin.ts (secret key) — Auth admin API, invitation
                       token lookup/minting, outbox worker, signed download URLs only
   /api/outbox/dispatch  bearer-secret endpoint for the scheduled email worker
   │                                                                │
   ▼                                                                ▼
 Supabase (one project per environment)                         Resend (prod) /
   Auth      invitation-only accounts, password reset, TOTP MFA    Mailpit (local)
   Postgres  tables + RLS + SECURITY DEFINER workflow functions
   Storage   private buckets `quarantine` and `project-files` (100 MB/object)
```

### Separation of concerns

| Concern | Where it lives |
|---|---|
| Authentication | Supabase Auth; session cookies via `@supabase/ssr` (`src/lib/supabase/server.ts`, `proxy.ts`) |
| Authorisation (primary) | PostgreSQL Row Level Security + column grants + guard triggers (`supabase/migrations/…_rls.sql`, `…_functions.sql`) |
| Authorisation (application) | `requireUser()` / `requireAdmin()` in every page and every server action (`src/lib/auth/dal.ts`) |
| Data access | Supabase client acting as the user; the privileged client is isolated in one `server-only` module |
| File handling | Private buckets + storage policies (`…_storage.sql`); quarantine → scan → release (worker in Stage 2) |
| Notifications | Durable `notification_outbox` → dispatcher (`src/lib/notifications/`) → transport (SMTP/Resend) |
| Presentation | Next.js App Router pages + Tailwind tokens (`src/app/globals.css`, `src/components/`) |

## 2. Key decisions

| Decision | Reason |
|---|---|
| **RLS is the security boundary**, UI checks are convenience | Spec §4/§19: "never substitute browser-only checks". Every table has RLS *forced*; `anon` has no table privileges at all. |
| Privileged state changes go through `SECURITY DEFINER` functions (`accept_invitation`, `approve_artwork`, `resend_invitation`, `retry_notification`) | They re-validate the caller from `auth.uid()` and cannot be bypassed by crafting table writes (no INSERT grant on `artwork_approvals`, memberships writable only by admins). |
| Column-level grants | Clients can update `profiles.full_name/phone` but never `is_admin`, `email` or `status`; nobody can write `invited_by`, `granted_by`, etc. |
| Composite foreign keys `(x_id, organisation_id)` | The database itself refuses to attach a row to a parent in another tenant — even for the service role. |
| Approval authority is its own table (`artwork_approval_permissions`), org-wide or per project | Spec §4: a Client Manager is not automatically an approver. Grant/revoke only; never edited; revoked automatically when membership is deactivated. |
| Off-portal approvals are recorded by admins through a separate function | Decision 1 Dec 2026: keeps evidence (channel, contact, date) and keeps portal approvals restricted to designated approvers. |
| `artwork_approvals` is immutable | `BEFORE UPDATE/DELETE/TRUNCATE` triggers reject changes for every role, including the service role. Snapshot columns record exactly what was approved (title, filename, version, SHA-256, declaration text). |
| Invitation tokens: 256-bit, hashed, minted at send time, kept in `private` schema | Raw tokens are never stored or placed in the outbox. Resending rotates the token, invalidating the previous link. |
| MFA-aware RLS (`private.session_ok()`) | Once a user enrols TOTP, all data access requires an `aal2` session — enforced in the database, not only in the UI. |
| Deactivation = profile status + Auth ban | Profile status cuts off data access instantly via RLS (even for unexpired JWTs); the Auth ban stops sign-in and refresh. |
| Next.js `cacheComponents: false` | All pages are per-user and tenant-scoped; no cross-request caching of tenant data. |
| Durable notification outbox | Emails are enqueued in the same transaction as the business event; dispatch is asynchronous, retryable, de-duplicated (`dedupe_key`) and visible to admins. |

## 3. Core flows

### 3.1 Invitation-only registration
1. Admin inserts an `invitations` row (RLS: admins only). Guard trigger forces `invited_by = auth.uid()`; an `AFTER INSERT` trigger enqueues `invitation.issued` in the outbox (no token).
2. The dispatcher claims the row, generates a random token, calls `mint_invitation_token()` (service role) which stores only `sha256(token)` in `private.invitation_tokens`, then emails `APP_URL/invite/<token>`.
3. `/invite/[token]` looks the token up server-side (`get_invitation_by_token`, service role only) and shows organisation, role and expiry.
4. New user: the server creates the Auth user **for the invited email address only** (`email_confirm: true` — possession of the emailed token proves control), signs them in, then calls `accept_invitation(token)` *as that user*.
5. `accept_invitation` checks the hash, expiry, revocation, prior acceptance, organisation status and that the signed-in email equals the invited email; it then creates the membership with the role **from the invitation row**. There is no parameter through which a user can choose a role or organisation.

Public sign-up is disabled in Supabase Auth (`[auth] enable_signup = false`).

### 3.2 Formal approval (database function ready in Stage 1; UI in Stage 3)
`approve_artwork(version_id, declaration_version, confirmed, idempotency_key)` — locks the version row, then re-validates: authenticated + active + MFA-compliant session; project access; version is the current `published` version; project not closed; currently valid designated approver permission (org-wide or project-scoped, active membership, active organisation); file scanned clean; declaration is the current wording; explicit confirmation. Writes an immutable record, logs a client-visible activity event, sets project status to *Approved*, and enqueues an immediate email to every active admin. Retries with the same idempotency key return the original record.

### 3.2b Approvals received outside the portal (decision 1 Dec 2026)
`record_artwork_approval(version_id, channel, client_contact_name, received_at, notes, idempotency_key, client_contact_user_id?)` — administrators only. Records an approval the client gave by email, phone or in person against the **current published version**, stating the channel, who approved and when (not in the future). Stored in the same immutable `artwork_approvals` table with `channel`, `recorded_by` and the `recorded-v1` declaration; a check constraint makes it impossible to label a recorded approval as a portal approval. Clients see the channel and contact name on the record.

### 3.3 Notifications
`private.enqueue_notification()` (dedupe on `dedupe_key`) → `claim_notifications()` (`FOR UPDATE SKIP LOCKED`, reclaims stale locks) → send → `complete_notification()` records a `notification_deliveries` row; failures back off exponentially (1, 2, 4 … minutes, capped at 6 h) and become `dead` after `max_attempts`. Admins see failures on the dashboard and at **Email delivery**, and can retry. The dispatcher runs immediately after actions that enqueue mail (`after()`), and on a schedule via `/api/outbox/dispatch`.

### 3.4 Files (foundation in Stage 1; upload UI in Stage 2)
* Clients register an upload (`project_files` row, `bucket = 'quarantine'`, `status = 'pending_upload'`) and may then write **only that exact object path** (`<org_id>/<file_id>/<name>`) in the `quarantine` bucket. No client can read, list, overwrite or sign any storage object.
* A scan worker (Stage 2) verifies size/type/hash, scans, and moves clean files to `project-files`, setting `status = 'available'`. A check constraint makes `available` impossible without `scan_status = 'clean'`.
* Downloads: the server checks access with an RLS query as the user, then issues a short-lived signed URL with `download` (Content-Disposition: attachment), so SVG/PDF/Office content never executes in the app's origin.
* Upload size is enforced at three layers: bucket `file_size_limit` (currently **50 MB** on the Supabase Free plan; 100 MB after upgrading), the project's global storage limit, and the `size_bytes` check constraint (100 MB ceiling). Large uploads go browser → Supabase Storage directly (TUS resumable), never through Vercel functions (which cap request bodies at ~4.5 MB).

## 4. Security controls checklist (Stage 1)

- [x] No public self-registration (Auth setting + test)
- [x] Tenant isolation via RLS, tested with two unrelated organisations (13 tenant tables)
- [x] Contributors limited to assigned projects; internal notes admin-only
- [x] No privilege escalation (role, admin flag, membership, approval authority) — tested
- [x] Approval authority validated in the database at commit time — tested (12 cases)
- [x] Immutable approval and audit records — tested
- [x] Private buckets, upload slots, no client reads, 100 MB limit — tested
- [x] Deactivation effective immediately — tested (API + browser)
- [x] Optional TOTP MFA, enforced by RLS once enrolled — tested (API + browser)
- [x] Open-redirect protection, generic login errors (no account enumeration), password policy (12+ chars, letters + digits)
- [x] Security headers (CSP, frame-ancestors none, nosniff, HSTS in prod, Referrer-Policy; invitation pages never leak the token cross-site)
- [x] Secret key only in `server-only` modules; `.env*` git-ignored
- [ ] Nonce-based CSP (Stage 4), malware scanning worker (Stage 2), rate limiting on app endpoints beyond Supabase Auth's limits (Stage 4)

## Stage 2 additions
* **Job requests:** draft → `submit_job_request()` (validates by briefing method, freezes a snapshot, emails admins) → admin `request_more_information()` / client `add_job_request_reply()` (append-only thread) → `accept_job_request()` (one transaction, row lock + unique key ⇒ exactly one project; files and mood board move with it) or `decline_job_request()`. Request status and project status are separate.
* **Mood boards:** `project_moodboards` / `moodboard_items` / `moodboard_revisions`, linked to the request and then the project. After submission, items are soft-removed and changes are sent as revisions (`submit_moodboard_changes()`), never silently overwriting the submitted brief.
* **Projects:** categories, priority, requested vs agreed dates, archive/reopen; Stage 3 statuses refused by a database trigger; `last_activity_at` maintained from activity; client-visible activity events for the project history.
* **"Waiting on" marker** (decision #23): derived in `src/lib/projects.ts` from status, the latest message's author and recent client uploads.
* **Discussion:** `post_project_message()` (idempotent; links the author's own scanned attachments); client posts email administrators immediately.
* **Emails:** every Stage 2 event has a branded template (`renderEventEmail`) with the request/project title, a clear action and an authenticated portal link; no attachments. Immediate dispatch after the triggering action (and after scan results); the scheduled worker retries.
