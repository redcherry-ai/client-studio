# Stage 3 — Artwork Reviews, Revisions & Approvals: implementation plan

Covers the Stage 3 brief (spec v1.3). Prepared 1 Dec 2026 after re-verifying Stages 1 and 2.

## 1. Verification of previous stages (brief §2)

| Check | Result |
|---|---|
| Repository, migrations, RLS reviewed | 13 migrations; RLS forced on every table; privileged writes only through `SECURITY DEFINER` functions |
| Authentication, memberships, roles | ✅ invitation, tenant, escalation and approval suites re-run |
| 50 MB uploads + secure downloads | ✅ live bucket limit 52,428,800 bytes; signed, audited, forced-download links |
| Project & file management, mood boards | ✅ Stage 2 suites (API + browser) |
| Notification outbox | ✅ de-duplicated, retried, dead-lettered, visible to admins; immediate dispatch after actions and scans |
| Full suites on a fresh database | ✅ **226 / 226** automated (Vitest), **23 / 23** browser journeys (Playwright), build and database lint clean |

### Upload limit audit (brief §2, §23)
The **active** limit is 50 MB: both storage buckets, the upload-slot check and the UI message. These leftover 100 MB settings are corrected in Milestone 1:

| Where | Today | Change |
|---|---|---|
| Local Supabase global limit (`config.toml`) | 100 MiB (allowed a real 100 MB test) | **50 MiB**, mirroring the Free plan |
| Upload-slot fallback, scan worker | hard-coded 100 MB ceiling | read **one validated setting** (`app_settings.max_upload_bytes`, default 50 MB, accepted range 1 B–100 MB) |
| Stage 1 test "accepts 100 MB" | performs a real 100 MB upload | replaced by: 50 MB exactly accepted, 50 MB + 1 rejected, setting validation, and a proof that raising the limit needs both the setting **and** a larger storage plan |
| Database ceiling on file size | 100 MB | kept as the **architectural maximum** (the Pro target), not the active limit |

Raising to 100 MB later: upgrade Supabase → raise the global storage limit → `scripts/set-upload-limit.mjs --mb 100`. The script updates the buckets and the validated setting together.

### Gaps against the Stage 3 brief (none blocking)
* Proofs are modelled as a single version per **project**, with one file each. Stage 3 needs **proof packages**, each with its own versions, several files per version, checksums, drafts and review status.
* Feedback has no status, no attachments table and no amendment trail.
* Approval permissions cannot be scoped to a single proof package.
* There is no "Red Cherry internal approval" and no admin approval authority.
* Approval records don't hold the approved file list or checksums.

## 2. Decisions (A–E agreed 1 Dec 2026)

| # | Question | Agreed |
|---|---|---|
| **A** ✅ | Decision #7 lets admins *record* a client approval received by email or phone. The new brief says an admin "cannot … create a client approval record attributed to someone else". Keep #7? | **Keep it as a third, clearly labelled type**: "Client approval received outside the portal — recorded by Red Cherry". It is attributed to the admin who recorded it, never shown as the client's own portal approval, and must name the channel, contact and date. **Should it count as client sign-off?** I recommend **yes**, since that was the purpose of #7. Otherwise I'll retire it. |
| **B** ✅ (applied in M5) | Decision #6 sets the *project* to "Approved" when artwork is approved. With several proof packages per project, that is misleading ("an approved proof is not a completed project"). | **Stop changing project status automatically.** Package statuses show approval state; you set the project status yourself. |
| **C** ✅ (`create-admin.mjs --internal-approver`) | Who counts as an "authorised Red Cherry administrator" for internal approval? Admin status alone must not be enough (brief §19). | A separate **"Can approve artwork for Red Cherry"** permission on admin accounts. It can only be set from the command line (like admin status itself), and Angela gets it at setup. |
| **D** ✅ | Does internal approval ever complete a package? | Only on projects marked **"client sign-off not required"** (default: required). Internal approvals are always recorded separately. |

| **E** ✅ | Staging-site logins for website previews | Stored encrypted in Supabase Vault; revealed only to project members once published; every reveal audited; never emailed or logged |

Other defaults, based on the brief's wording:
* A **change request** on the current version blocks approval until Red Cherry resolves it or publishes a new version. Plain **comments** don't block.
* One approval from any currently authorised designated client approver completes client sign-off for that package. A simultaneous second approval is recorded as "already approved by …", with no second state change.
* Unresolved feedback on a version becomes **Superseded** when a newer version is published. It stays in history.
* Intended review recipients default to everyone with access to the project.

## 3. Data model & migration strategy

**Approach:**
* Additive, ordered migrations; no production data exists yet.
* Existing proofs are **back-filled** into a default "Artwork" proof package per project, so Stage 1 and 2 data and tests keep their meaning.
* Immutable tables keep their protection. The one-off back-fill of `artwork_approvals` temporarily lifts the immutability trigger **inside the migration transaction only**. That is the documented maintenance path (see `database.md`).

| Migration | Contents |
|---|---|
| 014 `upload_limit_config` | `app_settings` (singleton, admin-readable, service-role write); `max_upload_bytes` validated 1 B–100 MB, default 50 MB; slot function and scan worker read it |
| 015 `stage3_enums` | `proof_status`, `version_review_status`, `feedback_status`, `approval_type` (client / internal / client_recorded), feedback file kinds |
| 016 `stage3_proofs` (**Milestone 1**) | **`proof_packages`** (+ `current_version_id`, review recipients); **`artwork_versions`**: package link, version number assigned only on publish (unique per package), one current version per package, review status, requested review date, published-version guard; **`artwork_version_files`** (several files per version, filename / size / SHA-256 snapshot, frozen once published); feedback: package link, status, attachments table, amendment trail; approval permissions: optional **package scope**; approvals: package link, **approval type**, approver role, confirmation, **approved-files table** with checksums, one authoritative client approval + one internal approval per version; profiles: `can_approve_internally`; projects: `client_signoff_required`; RLS for all; proof files invisible to clients until published; published proof files cannot be removed or re-shared by hand; Stage 3 project statuses selectable again |
| 017 `stage3_website_previews` (**addendum v1.4, Milestone 1 part**) | `proof_type` (artwork / website_preview) on packages — one workflow, not a copy; website fields (site name, staging origin, Vault-encrypted staging credentials, launch status ready / launched with who and when, live URL); versions carry preview URL, deployment / release reference and source revision, frozen once published; version file roles (artwork / screenshot / supporting PDF); `website_pages` (page list); `artwork_feedback_items` (page-specific, URL-specific or general items with their own status); website declarations; `launch_checklist_templates` (9 seeded, editable) and per-package `website_launch_checks` (Red Cherry only); `set_staging_credentials` / `reveal_staging_credentials` (audited, values never logged or emailed). URL validation: https only, no IPs, localhost, `.local` / `.internal`, embedded passwords or whitespace — the database refuses anything else, and the portal never fetches preview URLs server-side (no SSRF surface) |
| 018 `stage3_publishing` (**Milestone 2**) | `create_proof_package` (seeds the website launch checklist, normalises the staging origin), `save_draft_version` (one draft per package; website preview URL must be on the staging site), `add_version_file` / `remove_version_file` / `discard_draft_version`, `publish_artwork_version` (package row lock → sequential numbering; idempotency key; scan check; checksum snapshot; supersedes previous version and its open feedback; durable notifications to chosen reviewers or everyone on the project). Direct package inserts removed. |
| 019 `stage3_feedback` (**Milestone 3**) | `submit_artwork_feedback` (exact version; idempotent incl. simultaneous retries; refused on drafts, superseded and approved versions and for administrators; change requests set version + package to "changes requested", comments change nothing; website items per listed page / staging-site URL / whole site; attachments must be the author's own scanned-or-scanning `feedback` uploads, used once; annotated proofs must be PDFs; admins emailed at once), `add_feedback_amendment` (author only, while open); feedback uploads no longer trigger a separate "client upload" email; legacy one-attachment check removed |
| 020 `stage3_feedback_management` (**Milestone 4**) | `set_feedback_status` / `set_feedback_item_status` (admin only; submitted → acknowledged → in progress → resolved, resolved can be reopened on the current version; superseded is final; whole-submission resolve resolves its items; the submission follows its items; every change audited and shown in the client's activity, no email). When all change requests on the current version are resolved the proof returns to "awaiting client review"; reopening sends it back to "changes requested" |
| 021 `stage3_approvals` (**Milestone 5**) | One current declaration per kind (client, internal, website client, website internal, recorded). `approve_artwork` (designated client approvers only; never administrators), `record_artwork_approval` (decision A; attributed to the administrator; cannot predate publication), `approve_internally` (decision C: `can_approve_internally`; decision D: completes the proof only when client sign-off is not required). All lock the proof first, refuse non-current versions, are blocked by an open change request, keep one client-type and one internal approval per version, record the approved files with checksums and, for websites, the preview URL and deployment reference. Decision B: project status is no longer changed. `set_launch_check` / `set_launch_status` (ready for launch needs approval + complete checklist; launched needs a safe live URL, emails the client, is final) |
| 022 `stage3_final_files` (**Milestone 6**) | `package_final_files` (append-only, visible to the project team once sent) and `publish_final_files` (admin only; proof must be approved; only this project's scanned deliverables, each sent once; one email per batch, idempotent) |
| 023 `stage3_settled_feedback`, 024 `stage3_completion` (**Milestones 6–7**) | Feedback on approved versions cannot be reopened; brief §14 email content (short message, annotated-file indicator, approval type and time); internal approval notifies administrators (§19) |
| — | publish / feedback / approval / delivery functions and their tests, added with the milestone that uses them |

## 4. Milestones
| # | Milestone | Main work | Acceptance tests |
|---|---|---|---|
| **M1 ✅** | Proof & version database (done 1 Dec — 50 new tests, 278 total pass; 24/24 browser journeys) | Migrations 014–017 (incl. website previews); existing approval functions adapted to packages (no behaviour change until M5); fixtures and seed updated | RLS and immutability on every new table; cross-organisation isolation; unpublished proofs invisible; files frozen once published; numbering unique; 50 MB limit |
| **M2 ✅** | Admin publishing (done 1 Dec — 17 new API tests, 295 total pass; 5 new browser journeys, 28/28 pass) | Create Artwork Proof / Website Preview (title, description, files, notes, recipients, approvers, requested review date); drafts; transactional, idempotent `publish_artwork_version()` with concurrency-safe numbering; version history | Only admins publish; quarantined files refused; retries create no extra versions; concurrent publishes stay sequential |
| **M3 ✅** | Client review (done 1 Dec — 12 new API tests, 309 total pass; 6 new browser journeys, 33/33 pass) | Review page (website: open preview in new tab, reveal staging login, page-by-page feedback with screenshots) (version, files, sizes, dates, status, notes, Download Artwork, history); written feedback + annotated PDF + supporting files; `submit_artwork_feedback()` (idempotent; refuses superseded / approved versions) | Feedback linked to the exact version; annotated PDFs private; unauthorised clients refused |
| **M4 ✅** | Revisions & feedback management (done 1 Dec — 6 new API tests, 315 total pass; 3 new browser journeys, 36/36 pass) | Admin Artwork Feedback area (filters, unresolved first, brief + mood board side by side with original snapshot and changes); acknowledge / in progress / resolve; next version | New version supersedes previous; history preserved; feedback statuses audited |
| **M5 ✅** | Approvals (incl. website approval recording the deployment reference; launch readiness and checklist) (done 2 Dec — 12 new API tests, 329 total pass; 4 new browser journeys, 40/40 pass) | Package-scoped approver permissions; client and internal approval flows with unticked confirmation and versioned declarations; atomic re-checks; append-only records with file checksums | Brief §19 approval list, including concurrent approvals, approval vs feedback races, and other packages unaffected |
| **M6 ✅** | Notifications & final delivery (done 2 Dec — 6 new API tests, 335 total pass; 2 new browser journeys, 42/42 pass) | Ready for review / revised / approval confirmation (client); changes requested / approved (admin); final deliverables publication; dashboard widgets and filters | Brief §19 notification list; email failure never loses the record |
| **M7 ✅** | Testing & documentation (done 2 Dec — 342/342 automated, 43/43 browser incl. phone; report in `stage-3-report.md`) | Full functional, security and concurrency pass; completion report | Brief §21 checklist, item by item |
