# Setup and deployment

## Local development (no paid services)

Prerequisites: Node 22+, Docker.

```bash
npm install
```
```bash
bash scripts/dev-up.sh
```
(starts Docker if needed, Supabase, and ClamAV with bundled virus definitions)
```bash
node scripts/write-local-env.mjs
```
```bash
node --env-file=.env.local scripts/seed-demo.mjs
```
```bash
npm run dev
```

* App: http://localhost:3000 · Mail catcher (all local email): http://127.0.0.1:54324
* Run the scan worker alongside the app so uploads are released: `npm run scan:worker` (or `npm run scan:once` for a single pass).
* Demo logins are printed by the seed script (fictional data only).
* Bootstrap your own admin: `node --env-file=.env.local scripts/create-admin.mjs --email you@example.com --name "Your Name"`.
* Send queued email manually: use **Email delivery → Send queued emails now**, or
  `curl -X POST -H "Authorization: Bearer $OUTBOX_DISPATCH_SECRET" http://localhost:3000/api/outbox/dispatch`.

### Tests
```bash
npm test
```
```bash
npm run build && npm run test:e2e
```
The security suite refuses to run against a non-local Supabase URL.

## Environments
Keep **separate Supabase projects** for development/staging and production (spec §19). Never copy production data into development; use `seed-demo.mjs`.

## Low-cost option: one server
`docs/self-hosting.md` runs the portal, ClamAV and the workers on one small server with Supabase and Resend on free plans to start, then grows in steps. The managed setup below remains an option.

## Production setup (requires explicit approval — paid services)

### Supabase (start on Free, upgrade to Pro before real clients — decision #1)
* Free plan: 50 MB per file (current setting), 1 GB storage, pauses after ~1 week of low activity, no backups. Fine for development with demo data only.
* **Before inviting real clients:** upgrade to Pro, set Storage → Settings → global file size limit to 100 MB, run `node --env-file=<env> scripts/set-upload-limit.mjs --mb 100`, and set `NEXT_PUBLIC_MAX_UPLOAD_MB=100` in Vercel.
* Region: ap-southeast-2 (Sydney).
* First setup only: `supabase link --project-ref <ref>` then `supabase db push`. After that, the release workflow applies migrations (`docs/releases.md`).
* Auth settings (mirror `supabase/config.toml`): disable sign-ups; keep the email provider enabled; minimum password length 12 with letters+digits; secure password change on; TOTP MFA enabled; Site URL = production URL; redirect allow-list = `https://<domain>/**`.
* Auth email: configure custom SMTP (Resend SMTP) so password-reset mail comes from Red Cherry's domain. Recommended: change the *Reset password* template link to
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password` so it works across devices.
* Enable leaked-password protection, set session time-box / inactivity timeout (Auth → Sessions, Pro).
* Run `scripts/create-admin.mjs --email angela@redcherrymarketing.co.nz --name "Angela Barber" --internal-approver` (the only administrator).
* Dashboard access (Supabase, Vercel, Xero): named people only, two-step login on each (initially Angela Barber).

### Vercel
* Region `syd1`. Environment variables (Production only, never prefixed `NEXT_PUBLIC_` unless listed):

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public, RLS-limited |
| `SUPABASE_SECRET_KEY` | **secret** — server only |
| `APP_URL` | `https://studio.redcherrymarketing.co.nz` |
| `EMAIL_TRANSPORT` | `resend` |
| `EMAIL_FROM` | `Red Cherry Client Studio <angela@redcherrymarketing.co.nz>` (verify `redcherrymarketing.co.nz` in Resend) |
| `NEXT_PUBLIC_MAX_UPLOAD_MB` | `50` on Supabase Free, `100` on Pro |
| `RESEND_API_KEY` | **secret** |
| `OUTBOX_DISPATCH_SECRET` | **secret**, ≥ 32 random chars |

* Scheduled dispatch: Vercel Cron (`vercel.json`, Pro for per-minute) calling `/api/outbox/dispatch` with the bearer secret, **or** Supabase `pg_cron` + `pg_net`. Immediate dispatch already runs after each action; the schedule handles retries.

### Scan host (ClamAV + worker)
See `docs/storage.md` → *Deploying the scan host*. Needs the Supabase secret key, `APP_URL=https://studio.redcherrymarketing.co.nz` and the outbox dispatch secret. Without it running, uploads stay in quarantine and are never downloadable (safe, but unusable).

### Resend
Verify `redcherrymarketing.co.nz` (DKIM records, plus `include:` Resend in the **existing** SPF record — a domain may only have one SPF record, so merge rather than add). Keep or add a DMARC record. Free tier: 3,000 emails/month, 100/day.

## Production gate
Do not load real client data until: security suite passes against staging, Stage 2 malware scanning is live, backups/restore are verified, and Red Cherry signs off the privacy notice.
