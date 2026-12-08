# Enhancement specification v1.5: assessment and implementation plan

Covers the *Consolidated Enhancement Specification v1.5* (13 approved enhancements across Stages 2–4). Prepared 2 Dec 2026, straight after Stage 3 Milestone 7. **No v1.5 feature has been built yet.** This document is milestone **E1** (assessment and plan).

## E1. Existing implementation assessment

### Foundation verified (actual runs, fresh database; see `docs/evidence/stage3-*.txt`)
| v1.5 confirmed requirement (§2) | Status in the code today |
|---|---|
| 50 MB per file now, 100 MB later by configuration | ✅ One validated setting (`app_settings.max_upload_bytes`) plus the storage bucket limit. Enforced in the browser, the upload function and storage. Exactly 50 MB is accepted; 50 MB + 1 byte is refused (tested). |
| 50 MB applies to every upload area | ✅ Every upload, whatever the category (mood boards, request files, project files, proofs, annotated PDFs, screenshots, final files), goes through the same upload function, so it applies to each of them. **Brand Hub** uploads will use the same path. |
| Invitation-only, private storage, RLS, server-side authorisation, audit | ✅ Stages 1–3; 342 automated tests pass |
| Written briefs, mood boards or both | ✅ Stage 2 (three briefing methods; mood boards optional) |
| Designated client approvers + authorised Red Cherry approvals, kept distinct; internal never replaces required client sign-off | ✅ Stage 3 M5 (database-enforced approval types) |
| Immediate admin notifications for requests, feedback, approvals | ✅ Durable outbox; dispatched straight after the transaction |
| Website preview, feedback and approval | ✅ Stage 3 (addendum v1.4) |
| No browser PDF annotation editor | ✅ None built; annotated PDFs are uploaded |

**Infrastructure checked:**
* `pg_cron` (1.6.4) and `pg_net` (0.20.4) are available in the database. Both are also offered on Supabase's Free plan.
* The preview route currently serves **raster images only**. PDFs are download-only.

### What already exists for each enhancement, and what is new
| # | Enhancement (stage) | Reuse | New work |
|---|---|---|---|
| 4 | **Brand Hub** (2) | Private files, upload and scan pipeline, organisation RLS, mood-board item patterns | `brand_profiles` (optional multiple brands per organisation, optional member restriction), `brand_assets` and `brand_asset_versions` (each version **references** a `project_files` row, so nothing is duplicated), colours, typography, messaging, `project_brand_asset_references` (a request or project pins the exact asset version). Promote a final deliverable into the Hub. Deletion is blocked while anything references the file. |
| 5 | **Briefing templates** (2) | Job requests, three briefing methods, mood boards, `submitted_snapshot` (already freezes the request at submission) | `brief_templates`, versions, fields, `job_request_brief_responses`. Server-side validation per template version. The current fixed form becomes the editable **General design brief** template, and existing requests are untouched. Seven starter templates as specified. |
| 6 | **Duplicate job request** (2) | Snapshot, mood boards, Brand Hub references (E2a) | `duplicate_job_request()`: new draft, reusable answers, re-validated file and brand references, optional mood-board copy, dates flagged for review. Never copies approvals, statuses, deadlines, notes or prices. |
| 7 | **Approval checklists** (3) | The approval paths are already one locked transaction; the website launch checklist is a different, internal thing | Checklist templates, versions and items (required, optional, N/A with reason). The checklist is **frozen on the version at publish**. Approval functions accept responses and validate them atomically, and responses are stored per approval. Client and internal checklists are kept separate. |
| 10 | **Concept selection** (3) | Proof packages, versions, files, the feedback outbox | Proof type `concept_selection`: concepts with files, previews and rationale; append-only selections (prefer, rank, mix elements, none suitable) and a final selected direction. A database check means a concept package **can never be approved**. A chosen concept becomes a normal proof. |
| 9 | **Website diagnostics** (3) | Website feedback items, screenshots | Diagnostics per item: device, browser, OS and viewport, each marked *captured from Client Studio*, *supplied by client* or *from the preview*. The client can correct them. Sensitive query parameters are stripped from stored page URLs (also for existing items). |
| 8 | **Version comparison** (3) | Version history, version notes, image preview route | A *Compare versions* view (side by side on desktop, switchable on phones) and a dedicated "what changed" summary when publishing. **PDF page previews need a rendering step.** See infrastructure note 2. |
| 11 | **Approval certificates** (3) | Immutable approval records, approved files with checksums | An on-demand PDF built from the approval record alone. Uses the open-source `pdf-lib` library (free); NZ time with the UTC value shown; separate titles for client, website and internal approvals; audited downloads; no public URLs. Depends on E3a (checklist responses). |
| 13 | **Action Centre** (4) | Proofs list, feedback inbox, dashboard counts, "Waiting on" logic, outbox problems | One page built from live records (nothing is copied into a separate task list), plus a small table that stores each administrator's *read* markers. Reading an item never completes it. The client side gets a *Your actions* section. The administrator menu moves to a **sidebar**: the suggested 9 sections will not fit a top bar. |
| 15 | **Onboarding checklists** (4) | Invitations, organisation pages, Brand Hub (E2a) | Templates, items and per-client tasks. Uploads go into the Brand Hub. Never blocks job requests. Not a legal acknowledgement. |
| 14 | **Storage dashboard** (4) | `project_files` metadata; the storage service's own object table (actual stored sizes) | Usage by client, project and category, counting physical objects once. Configurable allowance and 70 / 85 / 95 % warnings, each sent once. Daily snapshots via `pg_cron`. A read-only *cleanup candidates* list (orphans, abandoned uploads); **nothing is deleted automatically**. |
| 12 | **Review reminders** (4) | `requested_review_date`, the outbox, active-recipient checks | Organisation defaults (on the due date, then 3 and 7 days overdue), with per-proof override, pause and manual send. Durable reminder events, one per step. Eligibility is re-checked before each send. A Red Cherry internal approval does **not** stop client-approval reminders. Runs on `pg_cron` (hourly) and enqueues into the outbox, using Pacific/Auckland for dates. |
| 16 | **Bulk downloads** (4) | Signed-URL downloads, file categories, approval records | The server re-checks every file and returns short-lived signed links. The browser builds the ZIP (open-source `fflate`) straight from storage, so nothing large passes through the web server, which caps response size. Manifest file, safe filenames, configurable limits. Larger sets are split into several bundles or prepared in the background on the worker server (see note 2). |

### Conflicts and clarifications with earlier specifications
* **Navigation:** the suggested administrator navigation (9 sections) needs a sidebar layout. Planned in E4a; until then the current top bar stays.
* **"Approval checklist" vs "launch checklist":**
  * The existing website *launch checklist* is Red Cherry's internal go-live list.
  * The v1.5 *approval checklists* are what an approver confirms.
  * Both stay, with distinct names.
* **Reminders:** I asked about these after Milestone 6; v1.5 §12 answers it, and they're planned in E4d.
* **Stage 2b (Job Tracker + Xero):** this was planned earlier and isn't covered by v1.5. See decision **F1**.
* **Stored page links:** v1.5 §9 asks for sensitive query parameters to be removed from stored page URLs. E3c now cleans new items on save and cleaned existing items once in its migration (a database check keeps them clean).

## Infrastructure notes (no paid service is added without your approval)
1. **Scheduling:**
   * `pg_cron` + `pg_net` cost nothing on Supabase Free and are enough for reminders, storage snapshots and threshold warnings.
   * A Free Supabase project pauses after about a week of inactivity, and nothing runs while it's paused. This shouldn't matter once the portal is in daily use.
   * Vercel Hobby cron runs only once a day, so I'm not relying on it.
2. **Worker server:**
   * Production already needs one small always-on server for the virus scanner (ClamAV).
   * That same server is the natural place for **PDF page previews** (rendered with a standard open-source tool into private images) and **very large ZIP bundles**. It is roughly US$5–15 a month (for example Fly.io or Railway), to be chosen when we deploy.
   * Until then, everything is built and tested locally, where the worker already runs. Nothing is marked complete if it can only run on infrastructure we don't have.
3. **New open-source libraries (free):** `pdf-lib` for certificates and `fflate` for ZIPs. For PDF previews, a renderer on the worker server: `poppler-utils`.
4. **Storage figures:**
   * Application figures come from the storage service's object table, which holds real stored sizes. They are **not** Supabase's billed usage.
   * The dashboard will say so. Provider-reported totals can be added if they become available through the API.

## Milestones (small and testable; each ends with full regression, commit and a short report)
| Milestone | Scope | Key acceptance tests |
|---|---|---|
| **E1** ✅ | Assessment and plan (this document) | Foundation verified by actual runs |
| **E2a ✅** (8 Dec: 12 new API tests + isolation on 8 new tables, 373 total pass; 4 new browser journeys, 47/47 pass) | Brand Hub: profiles, assets and versions, colours, typography, messaging, approved creative; client and admin pages; select assets when submitting jobs; promote deliverables | Cross-organisation and restricted-brand isolation; no storage duplication; historical references unchanged after replacement; referenced files cannot be deleted; 50 MB enforced |
| **E2b ✅** (8 Dec: 9 new API tests, 382 total pass; 3 new browser journeys, 50/50 pass) | Briefing templates: builder (12 field types, help text, order, required), preview, publish, archive, duplicate, category link, versioning; 7 starter templates; current form becomes *General* | Server-side required fields; visual-only briefs skip subjective questions but not factual ones; submitted briefs unchanged after edits; drafts keep answers; no code change needed for a new template |
| **E2c ✅** (9 Dec: 8 new API tests, 390 total pass; 3 new browser journeys, 53/53 pass) | Duplicate job request (client and admin) | Nothing historical copied; references re-validated; cannot reach another organisation's files; explicit submission sends the normal notification |
| **E3a ✅** (9 Dec: 18 new API tests, 408 total pass; 2 new browser journeys, 55/55 pass) | Approval checklists (client and internal), frozen at publish | Required items can't be bypassed by API; responses atomic with the approval; history unchanged after template edits |
| **E3b ✅** (9 Dec: 10 new API tests + 2 email-template tests, 420 total pass; 3 new browser journeys, 58/58 pass) | Concept selection | Selection can never become approval (database check); history append-only; admin notified immediately; selected concept becomes a normal proof |
| **E3c ✅** (10 Dec: 6 new API tests + 6 browser-detail parser tests + 1 email-template test, 433 total pass; 1 new browser journey, 59/59 pass) | Website feedback diagnostics | Source of each value recorded; client can correct; URLs sanitised; nothing unrelated collected |
| **E3d ✅** (10 Dec: 4 new API tests incl. the real PDF renderer, 437 total pass; 3 new browser journeys, 62/62 pass) | Version comparison and "what changed" notes; image previews now; PDF page previews via the worker | Only permitted versions; private previews; unsupported formats fall back to downloads |
| **E3e ✅** (11 Dec: 6 certificate unit tests + 5 API tests, 448 total pass; 1 new browser journey, 63/63 pass) | Approval certificates (PDF) | Matches the record exactly, including checklist and deployment ref; client and internal clearly titled; historical certificates remain; unauthorised downloads refused |
| **E4a ✅** (12 Dec: 3 new API tests, 451 total pass; 1 new browser journey, 64 browser tests pass) | Action Centre + administrator sidebar; client *Your actions* | Counts correct and organisation-scoped; items resolve from business records; reading ≠ completing |
| **E4b ✅** (12 Dec: 5 new API tests, 458 total pass; 1 new browser journey; 64 of 65 browser tests passed in the full run and the onboarding journey passed on re-run after a test-wording fix) | Onboarding checklists | Optional items never block jobs; uploads land in the Brand Hub; private |
| **E4c ✅** (12 Dec: 5 new API tests, 464 total pass; 1 new browser journey, 66 browser tests pass) | Storage dashboard and warnings | Reused files counted once; source of figures shown; threshold emails not repeated; approval evidence never offered for deletion |
| **E4d ✅** (12 Dec: 9 new API tests, 475 total pass; 1 new browser journey. Full browser run: 64 passed, 1 failed on an ambiguous link in the older briefing-templates test, which skipped its 2 follow-on tests; that test was fixed and its 3 tests pass on re-run) | Review reminders | No duplicates; stop on completion or supersession; paused projects and revoked users skipped; internal approval doesn't stop client reminders; history visible |
| **E4e ✅ (browser ZIPs; background bundles need the worker server, F6)** (12 Dec: 5 unit + 4 API tests, 484 total pass; 1 new browser journey, 68 browser tests pass) | Bulk downloads | File-by-file authorisation; internal files never in client bundles; limits and fallbacks; temporary files cleaned |
| **E5 ✅** (12 Dec; see `docs/enhancement-completion-report-v1.5.md`) | Integration and regression, desktop and phone usability, completion report (§25) | Spec §24 definition of completion, item by item |

## Decisions (F1–F6 agreed 8 Dec 2026)
| # | Question | Recommendation |
|---|---|---|
| **F1** ✅ | Where does the earlier **Stage 2b Job Tracker + Xero** fit? | After E4, before the first production launch. v1.5 doesn't depend on it. |
| **F2** ✅ | Multiple brands | Off by default. A brand can optionally be limited to named people in the organisation; everyone else in the organisation sees all brands. |
| **F3** ✅ | Existing job request form | Becomes the editable *General design brief* template; requests already submitted keep their exact original questions and answers. |
| **F4** ✅ | Which approval checklist applies | Each project category can have a default checklist, attached automatically when publishing, and Red Cherry can change it before publishing. Client and internal checklists are separate. |
| **F5** ✅ | Reminder recipients | The proof's chosen reviewers (or everyone on the project); the approval reminder goes to designated approvers only. Default steps: due date, then 3 and 7 days overdue; maximum three. |
| **F6** ✅ | Worker server for PDF previews and large ZIPs | Decide at deployment, alongside the ClamAV server. Until then these run locally, and are reported as *needs worker server* rather than complete. |
