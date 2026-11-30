# Setup and deployment

## Local development (no paid services)

Prerequisites: Node 22+, Docker.

```bash
npm install
```
```bash
npm run db:start
```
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

## Production setup (requires explicit approval — paid services)

### Supabase (Pro plan required)
* Free plan caps file uploads at 50 MB — **the 100 MB requirement needs Pro** (Storage → Settings → global file size limit ≥ 100 MB).
* Region: ap-southeast-2 (Sydney).
* `supabase link --project-ref <ref>` then `supabase db push` to apply migrations.
* Auth settings (mirror `supabase/config.toml`): disable sign-ups; keep the email provider enabled; minimum password length 12 with letters+digits; secure password change on; TOTP MFA enabled; Site URL = production URL; redirect allow-list = `https://<domain>/**`.
* Auth email: configure custom SMTP (Resend SMTP) so password-reset mail comes from Red Cherry's domain. Recommended: change the *Reset password* template link to
  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password` so it works across devices.
* Enable leaked-password protection, set session time-box / inactivity timeout (Auth → Sessions, Pro).
* Run `scripts/create-admin.mjs` once for each Red Cherry administrator.

### Vercel
* Region `syd1`. Environment variables (Production only, never prefixed `NEXT_PUBLIC_` unless listed):

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | public, RLS-limited |
| `SUPABASE_SECRET_KEY` | **secret** — server only |
| `APP_URL` | `https://<domain>` |
| `EMAIL_TRANSPORT` | `resend` |
| `EMAIL_FROM` | e.g. `Red Cherry Client Studio <studio@redcherry.co.nz>` (verified domain) |
| `RESEND_API_KEY` | **secret** |
| `OUTBOX_DISPATCH_SECRET` | **secret**, ≥ 32 random chars |

* Scheduled dispatch: Vercel Cron (`vercel.json`, Pro for per-minute) calling `/api/outbox/dispatch` with the bearer secret, **or** Supabase `pg_cron` + `pg_net`. Immediate dispatch already runs after each action; the schedule handles retries.

### Resend
Verify the sending domain (SPF, DKIM, DMARC). Free tier: 3,000 emails/month, 100/day.

## Production gate
Do not load real client data until: security suite passes against staging, Stage 2 malware scanning is live, backups/restore are verified, and Red Cherry signs off the privacy notice.
