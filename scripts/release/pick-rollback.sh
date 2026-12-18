#!/usr/bin/env bash
# Prints the commit to roll back to. Only versions that were released before are allowed.
set -euo pipefail
wanted=${1:-}
git fetch --quiet origin '+refs/heads/releases:refs/remotes/origin/releases' || { echo "::error::Nothing has been released yet." >&2; exit 1; }
git fetch --quiet --unshallow origin releases 2>/dev/null || true
mapfile -t released < <(git log --format=%H origin/releases -- live.env | while read -r c; do git show "$c:live.env" | sed -n 's/^COMMIT=//p'; done)
for c in "${released[@]}"; do
  if [[ -n $wanted ]]; then [[ $c == "$wanted" ]] && { echo "$c"; exit 0; }
  elif [[ $c != "${released[0]}" ]]; then echo "$c"; exit 0; fi
done
echo "::error::No matching earlier release was found." >&2
exit 1
