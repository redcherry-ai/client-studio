# Enhancement specification v1.5: completion report (milestone E5)

12 December 2026. Covers milestones E2a–E4e, built on the existing Stage 1–3 application. The plan and the per-milestone test counts are in `docs/enhancement-plan-v1.5.md`, and the database details are in `docs/database.md` (sections "Enhancement E2a" to "E4e").

**This is not a production-readiness statement.** Everything below has run on the local development stack only. Nothing has been deployed, no paid service has been added, and the go-live items at the end still need your approval.

## Actual automated test results (final run, fresh database)
The final full regression ran on 12 Dec: database reset, demo seed, schema lint, type generation, type check, lint, all unit and security tests, a production build, then all browser tests. Results: **schema lint clean; type check clean; ESLint 0 errors (4 warnings, unused variables); 484 of 484 unit and security tests passed (36 files); 70 of 70 browser tests passed, including the 2 new phone-size usability tests covering every v1.5 page for a client and for Red Cherry.**

Each milestone also ended with a full fresh-database regression. Two of those runs had one browser-test failure each, both in the test code rather than the application:
* **E4b:** a wording assertion in the new onboarding test. It was fixed, and the journey passed on re-run.
* **E4d:** an ambiguous link name in the older briefing-templates test. It was fixed, and its 3 tests passed on re-run.

Both are recorded in the plan.

## §24 Definition of completion, item by item
| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | All 13 enhancements implemented and tested | ✅ **Implemented, with two parts that need the worker server (see Deferred).** | E2a–E4e, each with API, security and browser tests |
| 2 | Existing functionality operational | ✅ | The whole Stage 1–3 suite passes in every regression |
| 3 | Existing client and project data intact | ✅ | Every migration is additive. The only change to existing data is decision F3 (the old request form became the *General* template), and submitted requests keep their exact questions and answers (tested). |
| 4 | Brand assets securely reused | ✅ | E2a: organisation and restricted-brand isolation; references pin exact versions; referenced files can't be deleted |
| 5 | Briefing templates managed without code | ✅ | E2b: builder, versioning, server-side required fields |
| 6 | Previous jobs duplicated safely | ✅ | E2c: nothing historical copied; references re-validated |
| 7 | Approval checklists operate correctly | ✅ | E3a: frozen at publish; required items enforced in the database; atomic with the approval |
| 8 | Artwork versions can be compared | ✅ images and websites. **PDFs need the worker server.** | E3d: side by side on desktop, switchable on phones. PDF page previews are rendered by the worker, which runs locally but is not deployed. |
| 9 | Website feedback has technical context | ✅ | E3c: device, browser, OS and viewport, with source labels; client can correct; URLs sanitised |
| 10 | Concept selection distinct from approval | ✅ | E3b: database check means a concept package can never be approved |
| 11 | Certificates reflect authoritative records | ✅ | E3e: built only from the immutable approval record; audited; no public URLs |
| 12 | Review reminders without duplication | ✅ **needs `pg_cron` in production** | E4d: one durable row per step with a unique index; overlapping runs tested |
| 13 | Action Centre accurate | ✅ | E4a: built from live records; organisation-scoped; reading ≠ completing |
| 14 | Storage usage meaningfully reported | ✅ | E4c: actual stored size, each object counted once, source shown. Note this is not Supabase's billed figure. |
| 15 | Client onboarding customisable | ✅ | E4b |
| 16 | Authorised files downloaded together | ✅ browser ZIPs up to 2 GB / 500 files per request. **Background bundles need the worker server.** | E4e: authorised file by file; internal files never in client bundles |
| 17 | 50 MB limit operational | ✅ | Every new upload area uses the same upload function; the boundary tests (exactly 50 MB accepted, +1 byte refused) pass |
| 18 | 100 MB configurable later | ✅ | `scripts/set-upload-limit.mjs` after upgrading the Supabase plan |
| 19 | Invitation-only registration | ✅ | Stage 1 tests pass unchanged |
| 20 | Client and internal approvals distinct | ✅ | Database-enforced types; separate checklists and certificate titles; an internal approval doesn't stop client reminders (tested) |
| 21 | Immediate admin notifications | ✅ | Outbox dispatched straight after each action. New: concept responses, onboarding complete, storage warnings. |
| 22 | Cross-organisation access tests pass | ✅ | Each new table has isolation tests; the tenant-isolation suite passes |
| 23 | No critical regressions or unresolved security failures | ✅ in the local test runs | See Known defects. A security review of the deployed configuration is part of go-live. |

## §25 Report

### Existing features reused
* **Files and storage:** the upload function, size limit, virus scan worker, private storage and signed-URL downloads. These were reused by the Brand Hub, onboarding uploads, previews and bulk downloads.
* **Notifications and audit:** the durable email outbox and its templates; the activity and audit log.
* **Access control:** organisation and project RLS helpers.
* **Proofs and approvals:** proof packages and immutable versions, approval records and permissions. These were reused by checklists, concepts, comparison, certificates and reminders.
* **Requests:** the job request snapshot and mood boards (briefing templates and duplication).
* **Website proofs:** the website feedback model (diagnostics).

### New features implemented
Brand Hub; custom briefing templates; duplicate job requests; approval checklists; concept selection; website feedback diagnostics; version comparison and "what changed" notes; approval certificates; Action Centre with the administrator sidebar and the client *Your actions* list; onboarding checklists; storage dashboard and warnings; review reminders; bulk downloads.

### Database migrations
There are 16 additive migrations, `20261208000100` to `20261212000400` (numbered 025–040 in `docs/database.md`). E4e needs none. Unlike earlier stages, two of them schedule `pg_cron` jobs:
* `storage-daily-snapshot`, daily at 14:15 UTC;
* `review-reminders-hourly`, every hour at :07.

### Routes and components (new)
* **Client pages:**
  * `/brand` (Brand Hub)
  * `/onboarding` (Getting started)
  * `/projects/[id]/proofs/[pkg]/compare` (version comparison)
  * concept selection inside the proof page
* **Administrator pages:**
  * `/admin/actions` (Action Centre)
  * `/admin/templates` (briefing templates) and `/admin/checklists` (approval checklists)
  * `/admin/onboarding` (onboarding checklists)
  * `/admin/storage` (storage dashboard)
  * `/admin/organisations/[id]/brand` (a client's Brand Hub)
  * the admin compare view
  * on the admin proof page, the review-reminders card; on each client page, the onboarding and reminder-default cards
* **APIs:**
  * `/api/approvals/[id]/certificate`
  * `/api/files/[id]/preview?page=N` (PDF page previews)
  * `POST /api/projects/[id]/bundle`
* **Components:** the administrator sidebar (a folding menu on phones), `CompareVersions`, `OnboardingTasks`, `BundleDownload`, and the reminder forms.

### Permission and security changes
* Every new table has RLS forced. Every new write goes through a SECURITY DEFINER function with `search_path = ''` that checks administrator, manager or approver rights.
* Service-only functions are not executable by signed-in users: preview claim and record, storage snapshot, reminder run.
* New append-only records (updates and deletes refused, even for the service role): concept selections and reminder history.
* Client bundles never contain internal files. Rows are checked as the user, then the release and visibility rules are applied again.
* Stored website URLs have sensitive query parameters removed.
* Certificates and previews use short-lived signed links only.

### Notification changes
New email templates:
* **To clients:** onboarding assigned; review reminder; approval reminder (sent to designated approvers only); concepts ready.
* **To administrators:** concept response; diagnostics corrected; onboarding completed; storage warning (70 / 85 / 95 %, each once).

All of these go through the existing outbox. Emails queued by the scheduled jobs are sent by the next dispatch, so production needs the scheduled dispatcher (see below).

### Performance testing results
These are real measurements, but on a **local** machine: production build (`next start`) and Supabase in Docker. They are not hosted figures. The database held 56 organisations, 107 projects, 365 file records, 224 versions, 2,742 activity events and 76 stored objects. Each figure is the median of 5 loads after a warm-up.

| Page | Who | Server response (ms) | Full load (ms) |
|---|---|---|---|
| `/admin` | Red Cherry | 45 | 270 |
| `/admin/actions` | Red Cherry | 55 | 185 |
| `/admin/storage` | Red Cherry | 71 | 101 |
| `/admin/onboarding` | Red Cherry | 52 | 85 |
| `/admin/proofs` | Red Cherry | 52 | 199 |
| `/admin/organisations` | Red Cherry | 49 | 111 |
| `/dashboard` | Client | 13 | 351 |
| `/brand` | Client | 119 | 151 |
| `/onboarding` | Client | 68 | 93 |
| `/projects` | Client | 112 | 138 |
| `/requests/new` | Client | 66 | 96 |

The reminder and storage jobs ran in well under a second in the security tests. Hosted figures will be slower because of network latency, and should be re-measured after deployment.

### Storage implications
* Brand Hub entries, request reuse and versions all **reference** existing file records, so files are never duplicated.
* New stored bytes come only from:
  * new uploads, subject to the same 50 MB limit;
  * PDF page previews: PNGs at up to 1400 px, at most 20 pages per PDF, made only by the worker.
* Certificates and ZIPs are generated on request and never stored.
* The storage dashboard reports actual stored bytes, which is not the same as Supabase's billed usage.

### Additional dependencies (all free and open source)
* `pdf-lib` and `@pdf-lib/fontkit` (certificates), with the DejaVu fonts (free licence in `assets/fonts/`).
* `fflate` 0.8.3 (browser ZIPs; pinned to a version without the 0.8.0–0.8.2 advisory, which concerns unzipping, something the app never does).
* `poppler-utils` in the worker image (PDF previews).
* `npm audit --omit=dev` reports 0 vulnerabilities.

### Current infrastructure limitations
* **Worker server (decision F6):** this is still to be chosen at deployment. It is needed anyway for the ClamAV virus scanner, and it is also what renders PDF page previews.
* **Supabase Free plan:**
  * the project pauses after about a week without use, and scheduled jobs don't run while it is paused;
  * storage is 1 GB, and 100 MB uploads need Pro.
* **Scheduled email dispatch:** the 70/85/95 % warnings and the reminders are only queued by `pg_cron`, so they need the scheduled outbox dispatcher (Vercel Cron on Pro, or `pg_cron` + `pg_net`) to actually be sent.
* **Bulk downloads:** these are built in the browser, so very large selections depend on the device's memory. Limits: 500 MB per ZIP and 2 GB per request, with a one-by-one fallback.

### Known defects (minor, none security-related)
* *Fixed 9 Dec:* on a phone, some pages (notably website and artwork proof pages) were wider than the screen, so the right side of their boxes was cut off. Every responsive layout grid now uses one full-width column on small screens, and the phone test now fails if any box extends past the screen edge. "Account" moved from the client menu to beside "Sign out", so the menu no longer runs off the screen.
* The storage page lists stored objects without a portal record as "unlinked" only after a day. Uploads in progress are deliberately not listed before then.

### Deferred features (not implemented; do not treat as available)
* **Background ZIP bundles** prepared on the server for selections above the browser limits, with an emailed link. Needs the worker server.
* **PDF page previews in production.** The code is built and tested locally with the worker, but they won't appear until the worker is deployed. Until then PDFs fall back to download, which is tested.
* Provider-reported (billed) storage totals, if Supabase makes them available through its API.
* Stage 2b Job Tracker + Xero (decision F1: after E4, before launch). Not part of v1.5.

### Outstanding production requirements (each needs your approval)
1. Choose and pay for the worker server: ClamAV scanning, PDF previews and, later, background bundles.
2. Decide on the Supabase plan (Free or Pro). Pro is needed for 100 MB uploads and more storage, and it avoids project pausing.
3. Set up scheduled outbox dispatch, and confirm that `pg_cron` is enabled on the hosted project.
4. Resend: verify the sending domain.
5. Set production environment variables and secrets (never committed).
6. Run a security review against the deployed configuration, then a go-live checklist run on production with fictional data.
7. Deploy to Vercel. Not done; this needs explicit approval.
