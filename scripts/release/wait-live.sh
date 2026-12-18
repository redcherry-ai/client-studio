#!/usr/bin/env bash
# Waits until the public site reports the expected commit.
# Usage: wait-live.sh <site url> <commit> [minutes]
set -euo pipefail
url=${1%/} commit=$2 minutes=${3:-20}
deadline=$((SECONDS + minutes * 60))
seen=
while (( SECONDS < deadline )); do
  now=$(curl -fsS --max-time 10 "$url/api/version" 2>/dev/null | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' || true)
  if [[ $now == "$commit" ]]; then echo "Live: $url is running $commit"; exit 0; fi
  if [[ ${now:-no answer} != "$seen" ]]; then seen=${now:-no answer}; echo "Waiting. Site currently reports: $seen"; fi
  sleep "${POLL_SECONDS:-15}"
done
echo "::error title=Release not confirmed::$url did not report this release within $minutes minutes. The server either kept the previous version, rolled back, or is not collecting releases. See docs/releases.md." >&2
exit 1
