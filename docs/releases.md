# Releases

How a change gets from chat to the live portal, without a terminal.

| Step | Who | What happens |
|---|---|---|
| 1 | Claude | Makes the change on a branch. GitHub runs every check against a throwaway copy with fictional data. |
| 2 | Derrick or Angela | Says yes in chat. Claude merges it to `main`. Nothing is live yet. |
| 3 | Derrick or Angela | Approves going live. Claude starts **Actions → Release to live** (or press *Run workflow* there). |
| 4 | GitHub | Repeats the checks, builds the images, takes an encrypted backup if the database is changing, and applies the database changes. |
| 5 | Server | Collects the approved version within about two minutes. If it isn't healthy within five minutes, it puts the previous version back. |
| 6 | GitHub | Goes green only when the live site itself reports the new version. |

GitHub holds no login to the server. The server reaches out to collect releases.

## One-time setup

### In GitHub (browser)
Settings → Secrets and variables → Actions.

| Kind | Name | Where the value comes from |
|---|---|---|
| Secret | `LIVE_DATABASE_URL` | The same value as `DATABASE_URL` in the server's settings file: Supabase → client-studio → Connect → Session pooler, with the database password |
| Variable | `LIVE_SUPABASE_URL` | Supabase → client-studio → Project URL |
| Variable | `LIVE_SUPABASE_PUBLISHABLE_KEY` | Supabase → API keys → the **publishable** key, never a secret key |
| Variable | `BACKUP_AGE_RECIPIENT` | The public backup key, starting `age1` (the same one the server uses) |

Optional variables: `MAX_UPLOAD_MB` (default 50; must match the server's setting) and `LIVE_URL` (default `https://studio.redcherrymarketing.co.nz`).

Then create a token for the server: GitHub → Settings → Developer settings → Personal access tokens → **Tokens (classic)**, with `read:packages` as the only permission. Note its expiry date. When it expires, new releases stop arriving but the portal keeps running.

### On the server (the last routine terminal session)
Log in, then:

```bash
cd "$(docker inspect client-studio-app-1 --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}')/.." && git pull && sudo bash deploy/updater/install.sh
```

It asks for the GitHub username and token, keeps a copy of the version now running, and switches on the two-minute check. It does not change the running portal.

## Rolling back
**Actions → Roll back live.** Leave the box empty for the previous release, or paste the commit id of an older one. The `releases` branch is the log of what went live and when.

Rolling back changes the portal, not the database. Database changes should therefore work with both the old and new version: add first, and remove old columns in a later release. The encrypted backup taken before each database change is kept for 30 days on the release run; restore it with `deploy/ops/restore-db.sh`.

## Changes that delete or rewrite data
The release stops and lists them. After review, run it again with **Allow database changes that delete or rewrite data** ticked. The check looks for common statements (drop, truncate, delete, update, column type changes). It is a prompt to review, not proof that a change is safe; code inside functions is not inspected.

## When a release does not go green
| Message | Meaning |
|---|---|
| Setting missing | One of the values above is not set |
| A failed check | Nothing was released. Claude can read the log and fix it |
| Release not confirmed | The database step finished, but the site did not report the new version in 20 minutes. Either the server rolled back, or it could not collect the release (often an expired token). The server's own log: `journalctl -u client-studio-updater -n 100` |

A failed version is not retried. Run the release again to try once more. If the token was the problem, the waiting release goes live by itself once the token is replaced (run `install.sh` again).

## What still needs the server
Changing a value in `deploy/server.env`, such as a replaced key, then `bash deploy/updater/update.sh --force` as the user that owns the folder; resizing; and provider-level problems.

## Not covered yet
There is no permanent staging site: the 2 GB server runs only the live portal. Checks use a throwaway copy in GitHub instead.
