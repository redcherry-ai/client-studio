#!/usr/bin/env bash
# Records the approved release on the `releases` branch, which the server checks every
# two minutes. The branch holds one small file, so its history is the release log.
# Usage: point-live.sh <commit> <release-id> <note>
set -euo pipefail
commit=$1 id=$2 note=$3
[[ $commit =~ ^[0-9a-f]{40}$ ]] || { echo "Not a full commit id: $commit" >&2; exit 2; }
work=$(mktemp -d)
trap 'git worktree remove --force "$work" 2>/dev/null || true' EXIT
if git fetch --quiet origin '+refs/heads/releases:refs/remotes/origin/releases' 2>/dev/null; then
  git worktree add --quiet --detach "$work" origin/releases
else
  git worktree add --quiet --detach "$work" HEAD
  git -C "$work" checkout --quiet --orphan releases-new
  git -C "$work" rm -rfq --cached .
  find "$work" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
fi
printf 'COMMIT=%s\nRELEASE_ID=%s\n' "$commit" "$id" > "$work/live.env"
git -C "$work" add live.env
git -C "$work" -c user.name='Release workflow' -c user.email='actions@users.noreply.github.com' commit --quiet -m "$note"
git -C "$work" push --quiet origin HEAD:refs/heads/releases
echo "Live is now set to $commit"
