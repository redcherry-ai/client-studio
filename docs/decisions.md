# Decision log

Decisions by Angela Barber (Red Cherry Marketing & Design). Changes to the confirmed requirements are marked **⚑**.

## 1 December 2026

| # | Topic | Decision | Effect in the build |
|---|---|---|---|
| 1 | Hosting plan | **⚑ Start on the Supabase Free plan**; upgrade to Pro before inviting real clients. | Per-file upload limit is **50 MB for now** (the Free plan maximum). Database ceiling stays 100 MB. Raise with `scripts/set-upload-limit.mjs --mb 100` and `NEXT_PUBLIC_MAX_UPLOAD_MB=100` after upgrading. Free-plan caveats accepted for development: 1 GB storage, pauses after ~1 week of low activity, no backups. |
| 2 | Malware scanning | Own scanner (self-hosted ClamAV), ~NZ$5–10/month. | Stage 2 scan worker. Client files never leave our infrastructure. |
| 3 | Domain | A portal subdomain; Angela can add DNS records. | Confirm exact name (proposed `studio.redcherrymarketing.co.nz`). |
| 4 | Sender address | `angela@redcherrymarketing.co.nz` | `EMAIL_FROM="Red Cherry Client Studio <angela@redcherrymarketing.co.nz>"`; verify `redcherrymarketing.co.nz` in Resend (merge SPF with the existing mail provider's record). Replies reach Angela's inbox. |
| 5 | Client Manager visibility | All projects in their organisation; Contributors only assigned projects. | As built. |
| 6 | Approval → project status | Formal approval sets the project to "Approved". | As built (both approval paths). |
| 7 | Admin approvals | **⚑ Red Cherry admins can record an approval received outside the portal** (email, phone, in person, other) and must record who approved and when. | New `record_artwork_approval()` (admin-only): channel, client contact name (optionally linked to a member), date/time received, notes, optional evidence file. Stored in the same immutable `artwork_approvals` table, labelled with its channel and "recorded by". Client portal approvals still require designated approver authority; admins cannot use the portal approval path. 5 new security tests. |
| 8 | Invitation expiry | 7 days. | As built. |
| 9 | Admin MFA | Optional (not mandatory). | Unchanged: optional TOTP for everyone. Risk noted: an admin password alone protects all client data — use a long unique password in a password manager. |
| 10 | Retention | Files 24 months after project completion; approvals + audit log 7 years; email delivery logs 90 days. | Published in the privacy notice; Stage 4 retention job. |
| 11 | Privacy contact | Angela Barber, angela@redcherrymarketing.co.nz (no separate privacy officer). | Privacy notice updated. |
| 12 | Dashboard access (Supabase, Vercel, Xero) | Named people only, each with two-step login. Initially: Angela Barber. | Deployment checklist. |
| 13 | Branding | Tracker logo and `#C6012B` are official. | Logo in header/sign-in, cherry scale derived from `#C6012B`, DM Sans typeface, email accent updated. |
| 14 | Time tracking users | Angela only. | Stage 2b: single running timer, sessions recorded against the admin user. |
| 15 | Xero contact names | Sometimes differ from the client's name. | Stage 2b: each organisation gets an editable "Xero contact" link (search-and-pick), not name matching. |
| 16 | Xero coding | Account 100 (Creative Services), tax type OUTPUT2, due 7 days. | Stage 2b defaults (editable in settings). |
| 17 | Invoice status | Drafts only; approved and sent in Xero. | Stage 2b. |
| 18 | Xero testing | Use Xero's Demo Company. | Stage 2b tests never touch real books. |
| 19 | Client view of time/cost | Not shown, for now. | All billing data admin-only (RLS + tests). |
| 20 | Admin notification recipient | angela@redcherrymarketing.co.nz | Admin emails go to every active admin; Angela is the only admin. |
| 21 | Pre-launch security review | Use the `app-security-review` skill. | Stage 4 gate. |
| — | Xero developer plan | Free Starter plan (NZ$0, ≤ 5 connections; we need 1). Confirmed on developer.xero.com/pricing. | Stage 2b. |

## 1 December 2026 (Stage 2)

| # | Topic | Decision | Effect in the build |
|---|---|---|---|
| 22 | Upload limit during Stage 2 | 50 MB is fine (confirms #1 against the Stage 2 brief's "100 MB" wording). | Unchanged: 50 MB on Free, 100 MB capability tested, raised on upgrade. |
| 23 | "Awaiting Red Cherry Review" status | Retired. Replaced by an automatic **"Waiting on: Red Cherry / Client"** marker in the admin project list, worked out from status and recent client activity. | Existing rows moved to New Request; value refused by the database; marker built in Stage 2 M3. |
