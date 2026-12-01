#!/usr/bin/env bash
# Bring up the full local development stack: Docker, Supabase, ClamAV.
# Usage: bash scripts/dev-up.sh
set -euo pipefail
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Starting Docker daemon…"
  (sudo -n dockerd >/tmp/dockerd.log 2>&1 &) || (dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
fi

echo "Starting Supabase…"
npx supabase start >/dev/null
until curl -sf -o /dev/null http://127.0.0.1:54321/storage/v1/status; do sleep 2; done

echo "Starting ClamAV (bundled virus definitions)…"
if docker ps -a --format '{{.Names}}' | grep -qx rc-clamav; then
  docker start rc-clamav >/dev/null
else
  docker run -d --name rc-clamav -p 127.0.0.1:3310:3310 -e CLAMAV_NO_FRESHCLAMD=true clamav/clamav:stable >/dev/null
fi
until docker exec rc-clamav clamdscan --ping 1 >/dev/null 2>&1; do sleep 3; done

[ -f .env.local ] || node scripts/write-local-env.mjs
echo "Ready: app env in .env.local · Supabase on :54321 · Mail on :54324 · ClamAV on :3310"
