# Storage configuration and file-handling design

## Buckets (both private — no public URLs exist)
| Bucket | Purpose | Who can write | Who can read |
|---|---|---|---|
| `quarantine` | Every **client** upload lands here first, unscanned | A client, only into an upload slot they registered (`project_files` row, `status = pending_upload`, exact path `<organisation_id>/<file_id>/<filename>`) | Nobody except administrators and the scan worker (service role) |
| `project-files` | Released files: scanned client files, Red Cherry proofs and deliverables | Administrators, scan worker | Nobody directly — downloads use a server-issued 60-second signed URL |

Per-file limit: **50 MB** on the Supabase Free plan (decision #1), **100 MB** after upgrading to Pro (`scripts/set-upload-limit.mjs --mb 100`; the automated suite proves a 100 MB upload succeeds and 100 MB + 1 byte is rejected). The database rejects metadata over 100 MB regardless.

## Logical categories
Every stored object has a `project_files` row whose `category` is one of:
`source` (client source files), `request_attachment` (job-request attachments), `feedback` (annotated PDFs / supporting material), `message_attachment`, `proof` (Red Cherry design proofs) and `deliverable` (final deliverables). Clients may only register `source`, `request_attachment`, `feedback` and `message_attachment`; `proof` and `deliverable` are administrator-only (RLS).

## Validation (enforced in the database for every role)
* **Type:** extension allow-list (`private.allowed_upload_extension`, mirrored in `src/lib/files/types.ts`, tested both ways). Executables, scripts and web pages are rejected; files with no extension are rejected.
* **Size:** bucket limit + `size_bytes ≤ 104,857,600` check.
* **Path:** must be `<organisation_id>/<file_id>/<filename>`; no control characters, slashes or backslashes in filenames.
* **Release:** `status = 'available'` is impossible unless `scan_status = 'clean'` (check constraint).

## Safe downloads (built in Stage 1)
`GET /api/files/:id/download` → `src/lib/files/download.ts`:
1. Looks the file up **as the signed-in user** (RLS decides visibility; another client's file, an internal file or a tampered id → 404, indistinguishable from "does not exist").
2. Refuses anything not `available` + `clean` in `project-files` — unscanned files cannot be downloaded by anyone, including their uploader.
3. Signs a 60-second URL with `download=<original filename>` so the response is `Content-Disposition: attachment` from the Supabase storage domain. SVG, PDF and Office files are never rendered inside the portal's own origin.

## Resumable upload approach (Stage 2 UI)
Browser → Supabase Storage **TUS resumable upload** endpoint (`/storage/v1/upload/resumable`, 6 MB chunks) using the user's own session token, directly into their registered quarantine slot. Files never pass through Vercel functions (which cap request bodies at ~4.5 MB). Progress, pause/resume and automatic retry come from the TUS client; an interrupted upload resumes from the last chunk. The UI checks type (`isAllowedUpload`) and size (`maxUploadBytes`) before starting; the server-side rules above remain the authority.

## Malware scanning integration (Stage 2, decision #2: own ClamAV)
1. Storage webhook / scheduled worker picks up `pending_upload` rows whose object now exists → sets `quarantined`.
2. Worker (service role, small self-hosted container running `clamd`) downloads the object, verifies actual size ≤ limit and computes SHA-256, then scans it (archives are scanned recursively).
3. Clean → copy to `project-files`, set `status = available`, `scan_status = clean`, record hash and `scanned_at`, delete the quarantine copy. Infected or unreadable → `rejected` / `infected`, delete the object, notify the administrator.
4. Until the worker exists, nothing can reach `available` for client uploads, so **downloads of unscanned files are blocked** (verified by tests).

## Backup and recovery
* Database: Supabase Pro daily backups (7 days) + point-in-time recovery add-on recommended. The Free plan used during development has **no backups** — no real client data until upgraded.
* Storage objects are **not** included in database backups: Stage 4 adds a scheduled copy of `project-files` to a second location in Sydney and a quarterly restore test into a separate non-production project.

## Stage 2 additions
* **One entry point for uploads:** `create_upload_slot()` (access, category for the role, type, the *live* bucket size limit, safe collision-resistant key `<org>/<uuid>/<safe-name>`). Clients can no longer insert file records directly. Administrators upload into their own quarantine slot like everyone else.
* **Categories:** Client Source Files · Red Cherry Working Files (always internal, database constraint) · Client-Facing Documents · Final Deliverables · Design Proofs and Feedback Attachments (Stage 3) · request, discussion and mood-board attachments.
* **Visibility:** *Internal only* or *Shared with project members*, changed only by administrators via `set_file_visibility()`. Sharing a client document or deliverable emails the project team.
* **Resumable uploads (built):** `src/components/file-uploader.tsx` — TUS 6 MB chunks direct to Supabase Storage, progress bar, automatic retries, manual Retry resumes from the last confirmed chunk (tested by interrupting a 13 MB upload after its first chunk), Cancel, Remove.
* **Scan worker (built):** `workers/scan-worker.ts` + `src/lib/scanning/*`. ClamAV INSTREAM; size and SHA-256 recorded; JPG/PNG/WEBP must really be images (magic bytes) and are stored with a fixed image content type; everything else as `application/octet-stream`. Infected or disguised files are deleted, rejected and reported to administrators. After a pass that released or rejected files, the worker prompts the portal to send the resulting emails immediately.
* **Abandoned uploads:** slots never completed within 24 hours are marked deleted and their partial objects removed (worker, every 15 minutes).
* **Safe image previews:** `GET /api/files/:id/preview` — released raster images only, 5-minute signed link, shown only inside `<img>`; SVG and other active content are never previewed.
* **Download audit:** every authorised download writes an administrator-only `file.downloaded` event. Revoking someone's access stops new download links immediately; a link already issued keeps working until it expires (at most 60 seconds).

### Deploying the scan host
`deploy/scan-host.compose.yml` runs ClamAV (with `freshclam` updates) and the worker on a private network on a small server (~NZ$5–10/month). clamd is never exposed to the internet. Secrets go in `deploy/scan-worker.env` on that host only (template: `deploy/scan-worker.env.example`). Verified here: the worker runs on the `node:22-alpine` base image against local ClamAV. The full image build could not complete in this workspace because Docker builds have no route to the npm registry through the workspace proxy — **build it once on the scan host or in CI**.

For the one-server setup, the same scanner and worker run inside `deploy/server.compose.yml` beside the portal; see `docs/self-hosting.md` for the scanner limits and memory settings.
