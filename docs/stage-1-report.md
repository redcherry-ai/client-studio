# Stage 1 — Foundation & Security: final report

**Verified:** 2 December 2026, against the Stage 1 brief (Master Development Specification v1.1) and the approved amendments in [`decisions.md`](decisions.md).
**Environment:** local Supabase (Postgres 17, Auth, Storage, Mailpit) + Next.js 16.4 production build. No hosted services provisioned, nothing deployed, fictional data only.
**Status:** Stage 1 complete and ready for Stage 2. **Not production-ready** — see *Outstanding risks*.

Every "✅" below was confirmed by a test that was **executed and passed** on 2 Dec 2026 (logs in [`evidence/`](evidence/)), unless marked *(documented)*.

---

## 1. Brief compliance

### Milestone 1 — Application foundation
| Requirement | Status | Where / evidence |
|---|---|---|
| Next.js + TypeScript | ✅ | Next 16.4.6, React 19.3, TS strict |
| Tailwind CSS | ✅ | Tailwind 4, brand tokens in `src/app/globals.css` |
| Logical folder structure | ✅ | `src/app`, `src/lib/{auth,supabase,files,invitations,notifications}`, `src/components`, `supabase/migrations`, `tests/{security,e2e}` |
| Environment-variable validation | ✅ | `src/lib/env.ts` (server, zod), `src/lib/supabase/public-env.ts` (public; refuses a secret key supplied as public) |
| ESLint, type checking, automated tests | ✅ | `npm run lint`, `npm run typecheck`, Vitest, Playwright — `evidence/static-checks.txt` |
| Professional base layout | ✅ | Red Cherry logo, `#C6012B`, DM Sans; responsive, no horizontal scroll at phone width |
| Public login page + protected routes | ✅ | `/login`; `src/proxy.ts` + `requireUser/requireAdmin` — e2e test 1 |
| Reusable loading, error, empty states | ✅ | `src/components/states.tsx` (`LoadingState`, `ErrorState`), `EmptyState` in `ui.tsx`; `error.tsx`, `global-error.tsx`, segment `loading.tsx` |
| README with local setup | ✅ | `README.md`, `docs/deployment.md` |
| **Acceptance:** runs locally, no TS/build errors | ✅ | `tsc: 0 errors`, `next build: success` |

### Milestone 2 — Supabase database foundation
| Requirement | Status | Where / evidence |
|---|---|---|
| Profiles, organisations, organisation memberships, project memberships, invitations | ✅ | `20261201000200_tables.sql` |
| Projects, project files (minimal) | ✅ (fuller than minimal) | same; file types/paths `20261202000200_file_types_and_storage.sql` |
| Approval permissions (foundation) | ✅ (complete) | `artwork_approval_permissions`, plus `approve_artwork()` and `record_artwork_approval()` |
| Audit events | ✅ | `activity_events` (append-only) + generic audit trigger |
| Notification outbox (foundation) | ✅ (working) | `notification_outbox`, `notification_deliveries`, dispatcher |
| FKs, uniqueness, timestamps | ✅ | incl. composite tenant FKs `(id, organisation_id)` |
| Least privilege | ✅ | `anon` has no table rights; column-level grants; RLS forced on every table |
| Role/invitation operations admin-only | ✅ | tests in `privilege-escalation`, `invitations` |
| **Acceptance:** migrations reproducible on a fresh DB | ✅ | `supabase db reset` applies all 8 migrations; `supabase db lint`: no errors — `evidence/db-lint.txt` |

### Milestone 3 — Authentication and invitation-only registration
| Requirement | Status | Evidence |
|---|---|---|
| Admin-controlled invitations; secure acceptance; activation | ✅ | e2e test 3 (real email via local mail catcher); 10 invitation security tests |
| Client login / logout | ✅ | e2e tests 1–3, 5 |
| Password reset | ✅ | e2e test 6 (real email link) |
| Email verification | ✅ | Email ownership is proven by the single-use invitation token sent to that address; accounts are created only for the invited address. Email confirmation is enabled in Auth for any other path. *(Email change is not offered in Stage 1.)* |
| Protected routes, session handling | ✅ | e2e test 1; forged / tampered / garbage / revoked sessions rejected — `stage1-audit` |
| Admin-controlled deactivation | ✅ | e2e test 5 (live session cut off, sign-in blocked); security tests |
| Public self-registration disabled | ✅ | `tenant-isolation` › "cannot self-register" |
| No self-promotion to admin or approver | ✅ | `privilege-escalation` (13 tests) |
| **Acceptance:** only invited clients can activate; unauthorised users cannot create accounts | ✅ | as above |
| *Extra:* optional TOTP two-step login, enforced by the database once enrolled | ✅ | e2e test 7; `storage-sessions-outbox` › MFA |

### Milestone 4 — Organisation and role security
| Requirement | Status | Evidence |
|---|---|---|
| Test users: RC admin, Org A manager / contributor / designated approver, Org B manager | ✅ | `tests/security/fixtures.ts` (plus an Org B project-scoped approver) |
| Org A cannot see Org B data | ✅ | 13 tenant tables × both directions |
| Contributors cannot change roles | ✅ | `privilege-escalation` |
| Managers cannot grant approval authority; only admins assign approvers | ✅ | `privilege-escalation`, e2e test 3 |
| No bypass by changing parameters / record ids | ✅ | `stage1-audit` › tampering (reads by id, writes re-pointing ids, RPCs with other clients' ids) |
| Internal notes never exposed to clients | ✅ | `tenant-isolation` › internal notes |
| **Acceptance:** cross-org and escalation tests pass | ✅ | 170/170 |

### Milestone 5 — Private file storage foundation
| Requirement | Status | Evidence |
|---|---|---|
| Private storage, categories: source, proofs, feedback, deliverables | ✅ | `quarantine` + `project-files` private buckets; `file_category` enum — `docs/storage.md` |
| Support up to 100 MB per file | ✅ **capability proven; currently set to 50 MB** | Test uploads exactly 100 MB successfully and rejects 100 MB + 1 byte with the bucket at the confirmed limit. Buckets run at 50 MB while on the Supabase Free plan (**approved amendment, decision #1**) |
| Authenticated upload authorisation | ✅ | uploads only into the user's own registered slot |
| Type validation | ✅ | extension allow-list in DB + app (tested both ways; executables / scripts / web pages / no-extension rejected) |
| Size validation | ✅ | bucket limit + DB ceiling (tests) |
| Private access, safe downloads | ✅ | `/api/files/:id/download` → RLS check → 60 s signed URL, forced `attachment` — `stage1-audit`, e2e test 8 |
| Resumable upload approach + malware scanning defined | ✅ *(documented)* | TUS direct-to-storage; self-hosted ClamAV worker (decision #2) — `docs/storage.md` |
| Unscanned files blocked from download | ✅ | even the uploader and admins get "not released" |
| No unrestricted uploads / public downloads | ✅ | no public buckets; no client read/list/sign |
| **Acceptance:** private uploads/downloads authorised correctly; 100 MB supported; cross-client access rejected | ✅ | as above |

### Milestone 6 — Basic application screens
Login ✅ · invitation acceptance ✅ · admin dashboard ✅ (with client / project / status filters) · client dashboard ✅ · client organisation management ✅ · user invitation management (send / resend / revoke) ✅ · role display and change ✅ · approver grant / revoke ✅ · account settings (details, password, two-step login) ✅ · logout ✅ · sample data (`scripts/seed-demo.mjs`) ✅ · client dashboard loads only authorised data (RLS) ✅.
**Acceptance** — admin invites, client activates, logs in, each sees the correct dashboard: ✅ e2e test 3.

### Milestone 7 — Testing and documentation
| Test area | Status | Where |
|---|---|---|
| Authentication | ✅ | e2e 1, 2, 6, 7 |
| Invitation-only registration | ✅ | `invitations`, `tenant-isolation`, e2e 3 |
| Expired and invalid invitations | ✅ | `invitations` (expired, revoked, re-used, rotated, wrong user, malformed) |
| Disabled accounts | ✅ | `approvals`, `storage-sessions-outbox`, e2e 5 |
| Role escalation | ✅ | `privilege-escalation` |
| Cross-organisation database access | ✅ | `tenant-isolation`, `stage1-audit` |
| Private file access | ✅ | `storage-sessions-outbox`, `stage1-audit`, e2e 8 |
| File-size enforcement | ✅ | 50 MB bucket, 100 MB capability, 100 MB DB ceiling |
| Missing or invalid sessions | ✅ | e2e 1, 8; `stage1-audit` (forged, tampered, garbage, revoked) |
| Secure server-side authorisation | ✅ | RLS / function tests; admin pages 404 for clients (e2e 3); worker endpoint 401 without secret (e2e 9) |

| Document | Where |
|---|---|
| Application architecture | `docs/architecture.md` |
| Environment variables | `docs/deployment.md`, `.env.example` |
| Database migrations | `docs/database.md`, `supabase/migrations/` |
| Storage configuration | `docs/storage.md` |
| Security permission model | `docs/permission-matrix.md` |
| Local development setup, test execution | `README.md`, `docs/deployment.md` |
| Backup and recovery | `docs/storage.md`, `docs/privacy-and-compliance.md` |
| Future notification integration | `docs/architecture.md` §3.3 |
| Deployment requirements | `docs/deployment.md` |

### Definition of Stage 1 complete
| # | Criterion | Status |
|---|---|---|
| 1 | Starts and builds | ✅ |
| 2 | Admin can securely log in | ✅ |
| 3 | Admin can create a client organisation | ✅ |
| 4 | Admin can invite a user | ✅ |
| 5 | Client can activate their account | ✅ |
| 6 | Public sign-up unavailable | ✅ |
| 7 | Client logs in and sees their authorised dashboard | ✅ |
| 8 | Admin manages membership and approver permissions | ✅ |
| 9 | Access to another client's data and files rejected | ✅ |
| 10 | Private storage supports files up to 100 MB | ✅ capability proven by test; **runs at 50 MB until the Pro upgrade** (decision #1) |
| 11 | Tests pass; security controls documented | ✅ |
| 12 | No privileged credentials exposed | ✅ `evidence/secret-exposure-scan.txt` |
| 13 | Ready for Stage 2 | ✅ |

---

## 2. Implemented features
Invitation-only accounts (7-day, single-use, hashed tokens rotated on resend) · sign-in / sign-out / password reset · optional TOTP two-step login enforced in the database · account deactivation with immediate effect · client organisations · member roles (Client Manager / Contributor) and project assignment · designated approver permissions (organisation-wide or per project, grant and revoke only) · formal approval function plus admin-recorded off-portal approvals (decision #7), both immutable · private storage with upload slots, type and size validation, unscanned-file lock-out and safe signed downloads · durable email outbox with retries, delivery log and admin retry · admin dashboard, client management, email-delivery monitor, append-only audit log · client dashboard · account settings · privacy notice · Red Cherry branding.

## 3. Files created or changed
* **Application (59 files, excluding tests and generated types):** `src/proxy.ts`; `src/app/**` (pages, server actions, `api/outbox/dispatch`, `api/files/[id]/download`, `auth/confirm`, `auth/signout`, loading / error boundaries); `src/components/{ui,form,states,app-header,portal-frame}.tsx`; `src/lib/{env,validation,labels,uploads}.ts`, `src/lib/auth/*`, `src/lib/supabase/*` (incl. generated `database.types.ts`), `src/lib/files/*`, `src/lib/invitations/*`, `src/lib/notifications/*`.
* **Database (8 migrations):** `supabase/migrations/*`, `supabase/config.toml`.
* **Tests:** `tests/security/*.test.ts` (7 files + fixtures), `tests/e2e/stage1.spec.ts`, `tests/totp.ts`, unit tests beside the code in `src/lib`.
* **Scripts:** `create-admin.mjs`, `seed-demo.mjs`, `set-upload-limit.mjs`, `write-local-env.mjs`.
* **Docs:** `README.md`, `docs/{architecture,database,storage,permission-matrix,privacy-and-compliance,deployment,implementation-plan,decisions,stage-1-report}.md`, `docs/evidence/*`, `docs/screenshots/*`.
* **Config:** `package.json`, `next.config.ts`, `vitest.config.mts`, `playwright.config.ts`, `eslint.config.mjs`, `tsconfig.json`, `.env.example`, `.gitignore`, `public/red-cherry-logo.png`.

## 4. Database migrations
| Migration | Contents |
|---|---|
| `20261201000100_foundation` | `private` schema, extensions, enums, utility triggers |
| `20261201000200_tables` | all 18 tables, composite tenant FKs, immutable approvals, append-only audit and delivery logs |
| `20261201000300_functions` | RLS helpers (MFA-aware), audit trigger, guard triggers, outbox functions, `accept_invitation`, `approve_artwork` |
| `20261201000400_rls` | grants, column grants, RLS policies on every table |
| `20261201000500_storage` | private buckets and storage policies |
| `20261201000600_invitation_lookup` | server-only invitation lookup for the acceptance page |
| `20261202000100_decisions_…` | 50 MB bucket limit; admin-recorded approvals (`record_artwork_approval`) |
| `20261202000200_file_types_and_storage` | upload type allow-list, path-layout and filename checks |

## 5. Test results (executed 2 Dec 2026)
| Suite | Result | Log |
|---|---|---|
| Vitest — security (API level, 2 organisations) + unit | **170 passed, 0 failed** (11 files) | `evidence/vitest-security-and-unit.txt` |
| Playwright — browser journeys (Chromium, production build) | **9 passed, 0 failed** | `evidence/playwright-e2e.txt` |
| ESLint / TypeScript / `npm audit --omit=dev` / `next build` | 0 problems / 0 errors / 0 vulnerabilities / success | `evidence/static-checks.txt` |
| `supabase db lint` | no schema errors | `evidence/db-lint.txt` |

During this audit the new tests found and fixed two real defects:
1. Files with **no extension** passed the type check, because the database treats "no match" as unknown, not false.
2. A root-level loading screen made `/admin` answer non-admins with **200 instead of 404**. No admin content was shown, but the status was wrong.

## 6. Security verification results
* **Tenant isolation:** no cross-organisation rows in any of 13 tenant tables, in either direction; cross-tenant writes and re-parenting refused, even for the service role (composite FKs).
* **Escalation:** clients cannot become admin, change roles or memberships, grant or hold approval authority they weren't given, publish artwork, release files, or write audit / outbox records.
* **Approvals:** portal approval needs a current designated approver at commit time. Admin-recorded approvals need the channel, contact and date. Both are immutable for every role.
* **Sessions:** forged, tampered, garbage, revoked and deactivated sessions get no data. Once MFA is enrolled, an aal1 session gets nothing until the second factor is verified.
* **Storage:** private buckets; uploads only into the user's own slot; executables rejected; no client reads or listing; unscanned files never downloadable; downloads forced to `attachment` with a 60-second link.
* **Credentials:** the secret key and the admin-level token are absent from the browser bundle and the git history. The only committed "secret" is the fake local placeholder. `.env.local` is not tracked.

## 7. Outstanding risks
1. **Not production-ready.** Hosting is not provisioned. The Free plan has no backups, pauses when idle, and has a 50 MB limit and 1 GB of storage. Upgrade to Pro before any real client data.
2. **Malware scanning is not built yet** (Stage 2). Until it is, client uploads can never be released, which is safe but not usable.
3. **Admin MFA is optional** (decision #9). One admin password protects all client data.
4. **CSP still allows inline scripts.** A nonce-based CSP is planned for Stage 4. App-level rate limiting beyond Supabase Auth's built-in limits is also not yet added.
5. **Deactivated users' tokens stay valid for up to 1 hour.** They return no data during that time, because the database checks account status on every query.
6. **Storage objects aren't backed up yet.** Database backups don't include files; a file backup and restore drill is planned for Stage 4.
7. **No independent review yet.** The pre-launch review with the `app-security-review` skill (decision #21) is still to do.
8. **Emails to clients go out through a scheduled worker.** Immediate dispatch already runs after each action; production needs a scheduler for retries (Vercel Cron or Supabase pg_cron).

## 8. Services and credentials still required
| Item | Needed for | Cost |
|---|---|---|
| Supabase project (Sydney), Free → Pro before go-live | hosting, DB, auth, storage | Free now; US$25/month on Pro |
| Vercel project | hosting the app | Free (Hobby) to start; Pro for per-minute cron |
| Resend account + `redcherrymarketing.co.nz` verification (DKIM, merge SPF) | sending email from angela@ | Free ≤ 3,000/month |
| Portal domain DNS (confirm `studio.redcherrymarketing.co.nz`) | public URL | — |
| Small server / container for ClamAV | malware scanning (Stage 2) | ~NZ$5–10/month |
| Xero developer app, Starter plan + Demo Company | Stage 2b invoicing | Free |
| Production secrets: Supabase secret key, Resend API key, outbox dispatch secret, Xero client secret | set in Vercel only | — |

## 9. Recommended next steps (Stage 2)
1. Confirm the portal domain. Create the Supabase Free project (Sydney) and Vercel project, run the migrations, create Angela's admin account. Use demo data only.
2. Build project creation and assignment, then the job-request submission function with an immediate admin email.
3. Add TUS resumable uploads (type and size checked before upload), the ClamAV scan worker and file listings with the download route already built.
4. Then Stage 2b, the Job Tracker port with Xero draft invoicing. Then Stage 3, the proof publishing and approval screens.
