# Privacy, reliability and compliance

> A successful build and passing tests do **not** establish legal compliance or production security. This document records the design position and the decisions Red Cherry still needs to make. Consider independent legal advice on the Privacy Act 2020 items.

## Information collected
| Category | Fields | Purpose |
|---|---|---|
| Account | name, work email, optional phone, password hash (Supabase Auth), MFA factor | sign-in, contact about projects |
| Organisation | organisation name, membership role, approver authority | access control |
| Project content | briefs, job requests, files, messages, feedback, approvals | delivering design work; approval evidence |
| Security & audit | sign-in events (Supabase Auth logs), activity events, email delivery log | security, dispute resolution |

No payment data, no special-category data is intended. Clients should be told not to upload unrelated personal information.

## Where it is stored
| Provider | Data | Recommended region | Notes |
|---|---|---|---|
| Supabase (Postgres, Auth, Storage) | all of the above | **ap-southeast-2 (Sydney)** — nearest region to NZ | data leaves NZ → IPP 12 cross-border disclosure; Australia has comparable privacy law. Sign Supabase DPA. |
| Vercel | transient request processing, logs | Function region `syd1` | avoid logging personal data; logs contain no file contents |
| Resend | recipient email, subject, short body | US (default) | emails contain no design files or confidential content; sign DPA |
| Xero (Stage 2b) | client business contact details, invoice lines (job title, hours, extras) | Xero's hosting (outside NZ) | Red Cherry already uses Xero; draft invoices only; OAuth tokens stored encrypted, admin-only |

## Who can access it
See `docs/permission-matrix.md`. Red Cherry administrators can see all client data. The only administrator is Angela Barber. Two-step login is optional for portal admins (decision #9 — use a long unique password). Supabase, Vercel and Xero dashboards: named people only, each with two-step login (initially Angela Barber).

## Retention and deletion (decided 1 Dec 2026)
* Active projects: retained while the client relationship is active.
* Closed projects: files retained **24 months** after completion, then deleted; approval records and audit trail retained **7 years**.
* Deactivated accounts: profile retained for audit linkage; personal fields can be anonymised on request where no legal hold applies.
* Notification outbox: purge sent rows after 90 days.
* Implementation: Stage 4 scheduled job + documented manual procedure for approvals (immutable by design).

## Access and correction requests (IPP 6 & 7)
Clients can update their own name/phone in **Account**. Other requests go to Angela Barber (angela@redcherrymarketing.co.nz), answered within 20 working days.

## Backup and restoration
* Development runs on the Supabase Free plan, which has **no backups** — acceptable only while there is no real client data. Supabase Pro (required before go-live): daily backups (7-day retention). **Point-in-time recovery** add-on recommended for approval evidence.
* Storage objects are *not* covered by database backups — Stage 4: scheduled copy of the `project-files` bucket to a second location (e.g. S3 in Sydney) and a tested restore runbook.
* Restore test to a separate (non-production) project at least quarterly.

## Security incident response (outline)
1. Contain: revoke sessions / deactivate accounts, rotate the Supabase secret key, OUTBOX_DISPATCH_SECRET and Resend key.
2. Assess: use `activity_events`, Supabase Auth and API logs to determine scope.
3. Notify: if a privacy breach is likely to cause serious harm, notify the **Office of the Privacy Commissioner** and affected individuals as soon as practicable (Privacy Act 2020, Part 6).
4. Record and review: incident log, root cause, control improvements.

## Third-party providers
Supabase, Vercel, Resend, Xero (Stage 2b); Stage 2 malware-scanning provider (to be chosen — prefer self-hosted ClamAV so files do not leave the environment).

## Client privacy information
The notice is published at `/privacy` (`src/app/privacy/page.tsx`) (contact and retention periods confirmed 1 Dec 2026).
