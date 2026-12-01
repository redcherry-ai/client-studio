# Stage 3 — Artwork Reviews, Revisions & Approvals: completion report

Brief: Master Specification v1.3, with the Website Preview addendum v1.4. Decisions A–E agreed 1 Dec 2026.
Report prepared 2 Dec 2026 after Milestone 7. Every result below comes from a run on a **freshly rebuilt local database** (all 24 migrations applied from scratch, demo data seeded). The raw outputs are in `docs/evidence/stage3-*.txt`.

> This is a working prototype running in a development environment. It is **not production-ready**: see *Outstanding configuration requirements*.

## Test execution results (actual runs)

| Check | Result | Evidence |
|---|---|---|
| Automated tests (Vitest: unit + database/API security) | **342 / 342 passed**, 20 files | `stage3-vitest.txt` (verbose, every test named) |
| Browser journeys (Playwright, real app + database + virus scanner + mail catcher) | **43 / 43 passed** in one run (42 desktop incl. setup, 1 phone-size) | `stage3-e2e.txt` |
| Type check (`tsc --noEmit`) | No errors | `stage3-typecheck.txt` |
| ESLint | 0 errors, 2 warnings (unused variables) | `stage3-eslint.txt` |
| Database lint | No errors; 1 informational note on a helper's return style | `stage3-db-lint.txt` |
| Production build | Succeeded | `stage3-build.txt` |
| `npm audit` (runtime dependencies) | 0 known vulnerabilities | `stage3-npm-audit.txt` |
| Concurrency suites re-run | approval/feedback race: 4 extra runs; duplicate feedback: 5 extra runs; all passed | run during M3 and M5 |

Stage 3 security suites: `stage3-model` (32), `stage3-publishing` (14), `stage3-feedback` (12), `stage3-feedback-management` (6), `stage3-approvals` (12), `stage3-delivery` (8), plus the updated Stage 1 `approvals` suite (22).

## Definition of Stage 3 complete (brief §21), item by item

| # | Requirement | Status | How it is shown |
|---|---|---|---|
| 1 | An administrator can publish a proof | ✅ | e2e *publishing proofs*; API `stage3-publishing` |
| 2 | The client receives a review notification | ✅ | e2e reads the real email in Mail catcher; API checks recipients |
| 3 | The client can securely download the proof | ✅ | e2e: signed redirect for the client, 404 for another organisation |
| 4 | Written comments | ✅ | e2e *client review and feedback* |
| 5 | Annotated PDF upload | ✅ | e2e uploads, virus-scans and attaches a marked-up PDF; private to the project team (API) |
| 6 | Immediate feedback notification to Red Cherry | ✅ | e2e reads “Changes requested — …” email; dispatch starts right after the transaction |
| 7 | Feedback linked to the correct version | ✅ | API: feedback stores the exact version; superseded/approved versions refuse feedback |
| 8 | Red Cherry can publish a revised version | ✅ | e2e version 2; API sequential numbering incl. quick succession |
| 9 | Previous versions and feedback remain in history | ✅ | e2e history shows v1 superseded with its feedback |
| 10 | Only designated client approvers and authorised Red Cherry administrators approve | ✅ | API: managers/contributors without permission, revoked, deactivated, other-organisation, unauthorised administrators all refused |
| 11 | Explicit confirmation | ✅ | Unticked checkbox; e2e shows the refusal message; server rejects `p_confirmed=false` |
| 12 | Client and internal approvals distinguished | ✅ | Separate approval types enforced by a database check; labelled distinctly on screen and in email |
| 13 | Records identify exact files and version | ✅ | `artwork_approval_files` with name, size, SHA-256; website approvals keep preview URL + deployment ref |
| 14 | Approved files cannot be silently replaced | ✅ | Published versions and their files are immutable even for the service role (API) |
| 15 | Immediate approval notifications | ✅ | Client approval → administrators; internal approval → administrators (added in M7) |
| 16 | Multiple proof packages progress independently | ✅ | API: package-scoped permissions; approving one package leaves others untouched |
| 17 | Final artwork securely delivered | ✅ | e2e final-file delivery; API: approved proofs only, scanned deliverables only, one email per batch |
| 18 | All relevant security tests pass | ✅ | 342/342 |
| 19 | 50 MB upload limit functional | ✅ | API: exactly 50 MB accepted, 50 MB + 1 refused; clear message offers alternatives |
| 20 | 100 MB can be enabled by configuration | ✅ | Validated setting + bucket limit; test proves both are needed (plan cap is hosted-only) |
| 21 | Job requests, project management and mood boards still work | ✅ | All Stage 1–2 suites and browser journeys pass |
| 22 | Concurrency and duplicate-submission tests pass | ✅ | Publish, feedback, approval, final-file and race suites |

Brief §19 test list: every item is covered. The last three items were added in M7: internal-approval notification, notification retries never duplicating an approval, and draft files invisible to clients.

## Completed features and workflows
* **Proof packages**: several per project, for artwork or a website preview. Each has numbered versions with several files and checksums, and a private draft until it is published.
* **Publishing**: one transaction that checks the virus scan, numbers the version safely under concurrency, and is idempotent. It supersedes the previous version and its open feedback, and emails reviewers (chosen people, or the whole project team).
* **Client review**: the current version, notes, the requested review date, downloads, and every version. For websites: open the preview in a new tab, reveal the staging login (audited), and give page-by-page feedback with screenshots.
* **Feedback**: change requests or comments, with annotated PDFs and supporting files. Submitted feedback is never edited; the author can add to it.
* **Feedback management**: a feedback inbox (unresolved first), status per submission and per website page item, and the original brief and mood-board changes shown beside the proof. Resolving every change request returns the proof to the client.
* **Approvals**:
  * Designated client approvers, scoped to the organisation, project or proof.
  * Client approvals received outside the portal and recorded by Red Cherry (decision A).
  * Red Cherry internal approval behind a separate right (decision C), which completes a proof only when client sign-off is not required (decision D).
  * An open change request blocks approval.
  * The confirmation screen lists the client, project, proof, version, files and approval type.
  * Approving no longer changes the project status (decision B).
* **Website launch**: an audited checklist; *ready for launch* requires approval and a complete checklist; *launched* records the live address and tells the client.
* **Final files**: sent as one batch after approval, with one email.
* **Dashboards**:
  * Red Cherry: proof counts by next action, a Proofs list (filters by status, client, type, approval and date, plus a search), and the feedback inbox.
  * Client: proofs to review (*Review & approve* only where authorised), and approved work with final files.
  * The "Waiting on" marker follows proof states.

## Database migrations (Stage 3)
| Migration | Purpose |
|---|---|
| `20261204000100_upload_limit_config` | Validated, central upload limit (50 MB now; 100 MB ceiling) |
| `…000200_stage3_enums` | Proof, review, feedback and approval types |
| `…000300_stage3_proofs` | Packages, versions, version files, feedback structure, approval types and files, package-scoped approvers |
| `…000400_stage3_website_previews` | Website proof type, safe preview URLs, page list, feedback items, Vault-encrypted staging login, launch checklist |
| `…000500_stage3_publishing` | Create / draft / publish functions |
| `…000600_stage3_feedback` | Submit feedback, amendments |
| `…000700_stage3_feedback_management` | Feedback and item statuses |
| `…000800_stage3_approvals` | Client / recorded / internal approvals; per-kind declarations; launch readiness |
| `…000900_stage3_final_files` | Final-file delivery |
| `…001000_stage3_settled_feedback` | Feedback on approved versions cannot be reopened |
| `…001100_stage3_completion` | Email content per brief §14; internal-approval notification |

All are additive. Existing Stage 2 data was back-filled into packages (verified on a populated database during M1).

## New routes and components
* **Red Cherry routes**:
  * `/admin/proofs` (all proofs).
  * `/admin/feedback` (feedback inbox).
  * `/admin/projects/[id]/proofs/[pkg]`: draft, publish, history, feedback, approvals, final files, reviewers and approvers, plus the staging login, pages and launch for websites.
* **Client route**: `/projects/[id]/proofs/[pkg]`, the review page (versions, approval, feedback, final files).
* **Components**: `components/proofs.tsx` (lists, version history, feedback, approval records, final files) and the client and admin proof forms.
* **Library**: `lib/proofs.ts` (loaders and plain-English error messages).
* **Changed**: both dashboards, the projects list, the project pages and the email templates.

## Approval permissions
* Client approval authority is granted by Red Cherry only, per organisation, project or proof. Grants can only be revoked, never edited, and deactivating a membership revokes them.
* Internal approval needs `can_approve_internally`, which only administrators can hold and which is set only from the command line: `scripts/create-admin.mjs --internal-approver`.
* Administrators can never use the client approval path.

## Email notification events
* **Client:** proof ready, revised proof ready, approval confirmed (says whether recorded or internal), final files ready, website live.
* **Red Cherry:** changes requested (says whether annotated files are attached), new comment or clarification, client approval, internal approval.

All emails go through the durable outbox, carry no files, and link to pages that need sign-in. Failed emails are visible and can be retried, and a failure never loses the business record (tested).

## Security verification
* Organisation isolation is tested on every new table.
* Drafts are invisible to clients.
* Published versions and approvals are immutable.
* Approval types are enforced by a database check.
* Staging logins are stored in Vault, never logged or emailed, and every reveal is audited.
* Preview URLs must be https, on public hosts and on the recorded staging site; private and internal addresses are refused.
* Download links are short-lived and signed.

## Known limitations
* **Proof previews:** proofs are downloaded, not previewed inline. Side-by-side comparison is planned (enhancement E3d).
* **Approval chains:** one approver per proof, as the brief specifies; multi-approver chains are not built.
* **Reminders:** there are no reminder emails for overdue reviews yet (planned as E4d).
* **Feedback reveal:** a client sees feedback only once it is submitted; there is no shared draft.
* **Seed timing:** the demo seed can fail if run within seconds of a database rebuild (the database is still starting). Running it again works.

## Outstanding configuration requirements (before any real client uses it)
* **Accounts and hosting:**
  * Supabase project (Free to start) and Vercel. Vercel Pro is needed for commercial use.
  * A small server for the virus scanner (ClamAV). Uploads cannot be released without it.
  * Resend for email, with DNS records for the sending domain.
* **Domain:** `studio.redcherrymarketing.co.nz`.
* **Accounts to create:** Angela's administrator account with `--internal-approver`, and real client invitations.
* **Raising the upload limit to 100 MB** needs Supabase Pro first.

## Recommended Stage 4 priorities
These are now set by the v1.5 enhancement specification. See `docs/enhancement-plan-v1.5.md` for the full plan:
1. **Action Centre** as Red Cherry's daily dashboard.
2. **Overdue review reminders.**
3. **Bulk downloads.**
4. **Storage usage dashboard.**
5. **Client onboarding checklists.**
