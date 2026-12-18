# Self-hosting on one server (low-cost path)

**Status: built and tested locally; not deployed.** Nothing here has been bought or put online. Each paid step needs Red Cherry's approval.

One small Linux server in Sydney runs the portal, the virus scanner and the background workers. Supabase (database, logins, private file storage) and Resend (email) stay hosted, starting on their free plans. This replaces Vercel and a separate scan server, and it grows in steps (see *Growing* below).

| On the server (`deploy/server.compose.yml`) | Job |
|---|---|
| `app` | The portal (Next.js standalone server, `deploy/app.Dockerfile`) |
| `clamav` | ClamAV virus scanner with automatic definition updates. No published port. |
| `scan-worker` | Scans every upload before release; renders preview images (PDF, AI, EPS, SVG, GIF, TIFF, BMP, HEIC, PSD) |
| `ops` | Sends queued email every minute; nightly encrypted database backup; weekly encrypted file backup; hourly health check with email alerts (`workers/ops.ts`) |
| `caddy` (profile `web`) **or** `cloudflared` (profile `tunnel`) | The only way in. Caddy serves HTTPS on ports 80/443 with automatic certificates; a Cloudflare Tunnel needs no open ports but needs the domain's DNS on Cloudflare. |

## What was and wasn't tested here
Tested on the local stack: the standalone portal build (`BUILD_STANDALONE=1`), which passed **all 70 browser tests** on a fresh database (9 Dec 2026, after a fix so redirects use `APP_URL` instead of the server's listen address and a test-locator fix); the ops worker's email, backup and health tasks, the backup → wipe → restore drill, and the scanner settings. **Not run here:** building the three container images, because this workspace's Docker has no access to package registries. Build them on the server (step 8 below) and do step 9's checks before any real client is invited.

## Sizing (measured on the local stack, 9 Dec 2026)
* ClamAV: **1.1 GB** steady. With its default settings it briefly holds two copies of the virus database while reloading updates (**2.0 GB** peak, measured). The compose file sets `ConcurrentDatabaseReload no`, which keeps it at 1.1 GB; scans wait about a minute during each reload instead.
* Portal: about **210 MB** (standalone server, after signing in and loading proofs). Capped at 384 MB of heap.
* Workers: well under 256 MB each (capped).
* **A 2 GB server works with a 2 GB swap file; 4 GB is comfortable.** The health check emails when free memory drops below 10% or swap use passes 768 MB — that's the signal to resize. Resizing at the provider keeps the disk and takes minutes.

## Scanner limits
`StreamMaxLength` and `MaxFileSize` are 110 MB, so whole files up to the 100 MB ceiling are scanned (tested here with a 99 MB file). `AlertExceedsMax yes` makes anything too large or too deeply nested to scan fully count as a finding, so it is rejected rather than passed unscanned. The EICAR test file is detected (tested).

## One-time setup (needs approval: server and domain record)
1. **Server:** Ubuntu 24.04, 2 GB (or 4 GB), Sydney region. Log in with an SSH key only; disable password login.
2. **Basics:**
   ```bash
   sudo apt update && sudo apt install -y unattended-upgrades docker.io docker-compose-v2 git ufw
   ```
   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```
   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw allow 443/udp && sudo ufw enable
   ```
   (With the tunnel profile, allow OpenSSH only.) Note that Docker-published ports bypass ufw; only Caddy publishes ports in this setup.
3. **Code:** clone the repository with a read-only deploy key.
4. **Backups bucket:** an S3-compatible bucket off the server (e.g. Cloudflare R2), with an access key limited to that bucket and a lifecycle rule deleting objects after 35 days. Check the provider's free allowance; at Supabase Free sizes the backups are a few GB at most.
5. **Backup key:** on Angela's computer, not the server: `age-keygen -o client-studio-backup.key`. Store the private key in the password manager and a printed copy offline. Only the public key (`age1…`) goes on the server. A stolen server or bucket therefore cannot read any backup.
6. **Settings:** `cp deploy/server.env.example deploy/server.env && chmod 600 deploy/server.env`, then fill it in. `DATABASE_URL` is Supabase's **session pooler** connection string (IPv4).
7. **DNS:** an A record `studio` → the server's IP (web profile).
8. **Start:**
   ```bash
   docker compose -f deploy/server.compose.yml --env-file deploy/server.env --profile web up -d --build
   ```
   The first start takes several minutes while ClamAV downloads its definitions; uploads wait in quarantine until it is ready.
9. **Check:** sign in; upload the EICAR test file (rejected) and a PDF (released with previews); run a backup by hand and confirm the two files appear in the bucket:
   ```bash
   docker compose -f deploy/server.compose.yml --env-file deploy/server.env exec ops node --experimental-strip-types workers/ops.ts --run backup-db
   ```
   ```bash
   docker compose -f deploy/server.compose.yml --env-file deploy/server.env exec ops node --experimental-strip-types workers/ops.ts --run backup-files
   ```

## Updating
Releases are automatic once the server has been set up to collect them: see `docs/releases.md`. No terminal is needed for a normal change.

Fallback, only if GitHub is unavailable: build on the server with the start command in step 8. Such a build is replaced by the next automatic release.

## Backups and restore
* **Database:** daily at 15:30 UTC (03:30 / 04:30 NZ): `pg_dump` of the `public`, `private`, `auth` and `storage` schemas, encrypted with `age`, uploaded as `db/<time>.dump.age`.
* **Files:** weekly, Sunday 16:00 UTC: every object in every bucket plus a manifest of content types, as `files/<time>.tar.age`. This is a full copy each week, which suits Supabase Free sizes; revisit when storage grows past a few GB.
* A failed backup emails an alert straight away; the hourly health check also alerts if the last good database backup is over 36 hours old or the last file backup over 8 days.

**Restore** (into a new Supabase project, or the same one):
1. Apply the schema: `supabase link --project-ref <ref>` then `supabase db push`.
2. Download the latest `db/…dump.age` and `files/…tar.age` from the bucket.
3. Database (needs `pg_restore`/`psql` 17 and `age`; the `ops` image has all three):
   ```bash
   deploy/ops/restore-db.sh db-backup.dump.age client-studio-backup.key "<target session-pooler URL>"
   ```
   It loads the rows of `public`, `private` and `auth` with triggers suspended (`session_replication_role = replica`, as in Supabase's restore guide), replacing the rows the migrations created.
4. Files:
   ```bash
   age --decrypt --identity client-studio-backup.key --output files.tar files-backup.tar.age && mkdir restore && tar -C restore -xf files.tar
   ```
   ```bash
   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… node --experimental-strip-types workers/restore-files.ts restore
   ```
5. Sign in and spot-check a project, a proof preview and a certificate.

**Restore drill, 9 Dec 2026 (local stack, fictional data):** backed up, wiped the database with `supabase db reset`, restored. All **97** table row counts in `public`, `private`, `auth` and `storage.objects` matched the pre-wipe counts; **18 of 18** files restored with their content types; the restored portal signed in, showed PDF page previews and produced an approval certificate. Still to prove: the same drill against a hosted Supabase project (checklist step 8), where `session_replication_role` relies on Supabase granting it to the `postgres` role.

## Growing
| Step | When | Change |
|---|---|---|
| Resize the server to 4 GB | Memory or swap alerts | Provider control panel; no other change |
| Supabase Pro | Files near 800 MB, downloads near 5 GB a month, uploads over 50 MB, or proper hosted backups wanted | Upgrade; set the file limit to 100 MB (`scripts/set-upload-limit.mjs --mb 100`), `NEXT_PUBLIC_MAX_UPLOAD_MB=100`, rebuild |
| Resend Pro | Busy days pass 100 emails | Upgrade; no code change |
| Vercel (optional) | Only if the server becomes the bottleneck | Move the `app` service to Vercel; keep the rest of this server as the scan host (`deploy/scan-host.compose.yml`) |

## Supabase Free caveat
Free projects pause after a week without activity. The scan worker queries Supabase every 10 seconds, which should count as activity, but Supabase doesn't define it; watch the first quiet week. A paused project is restored from the Supabase dashboard.
