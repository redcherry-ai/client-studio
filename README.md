# Red Cherry Client Studio

Private client collaboration and artwork approval portal for **Red Cherry Marketing & Design** (New Zealand).

**Status:** Stage 2 (Projects, Job Requests & File Management, incl. mood boards) complete — see [`docs/stage-2-report.md`](docs/stage-2-report.md). Stage 1: [`docs/stage-1-report.md`](docs/stage-1-report.md). Not production-ready.

Stack: Next.js 16 (App Router, TypeScript, React 19), Tailwind CSS 4, Supabase (Postgres + RLS, Auth, Storage), Resend, Vercel.

## Confirmed requirements (do not change without approval)
1. Maximum individual upload: **100 MB** (DB ceiling). Currently **50 MB** while on the Supabase Free plan — see `docs/decisions.md` #1.
2. Formal artwork approval by **designated client approvers** in the portal (`approve_artwork()`), or recorded by a Red Cherry admin when received by email/phone/in person with who and when (`record_artwork_approval()`) — decision #7.
3. **Immediate** administrator email for new requests, feedback and approvals (durable outbox, dispatched straight after the action).
4. **Invitation-only** registration controlled by Red Cherry administrators.

## Quick start (local, free)
```bash
npm install
```
```bash
bash scripts/dev-up.sh
```
```bash
node --env-file=.env.local scripts/seed-demo.mjs
```
```bash
npm run dev
```
```bash
npm run scan:worker
```
Then open http://localhost:3000. Local email: http://127.0.0.1:54324.

## Tests
```bash
npm test
```
```bash
npm run build && npm run test:e2e
```

## Documentation
| Doc | |
|---|---|
| [Architecture](docs/architecture.md) | layers, decisions, flows, security controls |
| [Database](docs/database.md) | data model and constraints |
| [Storage](docs/storage.md) | buckets, validation, safe downloads, resumable uploads, malware scanning, backups |
| [Permission matrix](docs/permission-matrix.md) | who can do what, and where it is enforced |
| [Privacy & compliance](docs/privacy-and-compliance.md) | NZ Privacy Act 2020 considerations (draft) |
| [Setup & deployment](docs/deployment.md) | local setup, environments, production checklist |
| [Implementation plan](docs/implementation-plan.md) | Stage 1–4 milestones |
| [Stage 2 plan](docs/stage-2-plan.md) / [Stage 2 report](docs/stage-2-report.md) | Stage 2 design decisions, evidence, outstanding work |
| [Stage 1 report](docs/stage-1-report.md) | test evidence, outstanding work |
| [Decision log](docs/decisions.md) | decisions and approved requirement changes |

## Layout
```
supabase/migrations/   schema, RLS, functions, storage policies (source of truth for security)
src/proxy.ts           session refresh + signed-out redirect
src/lib/auth/          data access layer (requireUser / requireAdmin), MFA helpers
src/lib/supabase/      user-scoped client, privileged admin client (server-only), generated types
src/lib/notifications/ outbox dispatcher, email templates, transports
src/app/               pages and server actions (admin/, dashboard/, invite/, login/, account/)
tests/security/        API-level security acceptance suite (two demo organisations)
tests/e2e/             Playwright browser journeys
workers/               ClamAV scan worker (runs on the scan host)
deploy/                scan-host compose file and env template
scripts/               create-admin, seed-demo (local only), write-local-env
```
