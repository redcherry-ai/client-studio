#!/usr/bin/env bash
# Collects the approved release and puts it live. Runs on the server every two minutes
# (client-studio-updater.timer). The server only ever reaches out: nothing logs in to it.
#
#   update.sh           apply a new release, if there is one
#   update.sh --force   re-apply the current release (after editing deploy/server.env)
#
# If the new version does not become healthy, the previous version is put back.
set -euo pipefail

STATE_DIR=${STATE_DIR:-/var/lib/client-studio-updater}
REPO_DIR=${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
HEALTH_SECONDS=${HEALTH_SECONDS:-300}
IMAGE_PREFIX=ghcr.io/redcherry-ai/client-studio
OURS=(app scan-worker ops)

log() { echo "[updater] $*"; }
field() { sed -n "s/^$1=//p" | head -n1; }
repo() { git -C "$REPO_DIR" "$@"; }

compose() { # compose <image tag> <args…>
  local tag=$1; shift
  RELEASE_TAG=$tag docker compose -f "$REPO_DIR/deploy/server.compose.yml" \
    --env-file "$REPO_DIR/deploy/server.env" --profile "$(cat "$STATE_DIR/profile")" "$@"
}

start() { # start <commit> <image tag> <commit it replaces>
  compose "$2" up -d --no-build || return 1
  # The front door's settings file is mounted by inode, so a changed file needs a new container.
  if [[ $(cat "$STATE_DIR/profile") == web ]] && ! repo diff --quiet "$3" "$1" -- deploy/Caddyfile; then
    compose "$2" up -d --no-build --no-deps --force-recreate caddy || return 1
  fi
}

healthy() { # healthy <image tag>
  local deadline=$((SECONDS + HEALTH_SECONDS)) id svc ok
  while (( SECONDS < deadline )); do
    ok=1
    for svc in "${OURS[@]}"; do
      id=$(compose "$1" ps -a -q "$svc") || id=
      if [[ -z $id ]]; then ok=0; continue; fi
      case $(docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id") in
        running/healthy) ;;
        running/none) [[ $(docker inspect -f '{{.RestartCount}}' "$id") == 0 ]] || ok=0 ;;
        *) ok=0 ;;
      esac
    done
    (( ok )) && return 0
    sleep "${POLL_SECONDS:-5}"
  done
  return 1
}

save() { # save <file> <commit> <tag> <release id>
  printf 'COMMIT=%s\nTAG=%s\nRELEASE_ID=%s\n' "$2" "$3" "$4" > "$STATE_DIR/$1.tmp"
  mv "$STATE_DIR/$1.tmp" "$STATE_DIR/$1"
}

tidy() { # keep the running and previous images only
  local keep1=$1 keep2=$2 svc tag
  for svc in "${OURS[@]}"; do
    docker image ls --format '{{.Tag}}' "$IMAGE_PREFIX-$svc" | while read -r tag; do
      [[ $tag == "$keep1" || $tag == "$keep2" ]] || docker image rm "$IMAGE_PREFIX-$svc:$tag" >/dev/null 2>&1 || true
    done
  done
}

main() {
  exec 9>"$STATE_DIR/lock"
  flock -n 9 || exit 0

  local force=0; [[ ${1:-} == --force ]] && force=1
  local cur_commit cur_tag cur_id commit id
  cur_commit=$(field COMMIT < "$STATE_DIR/current")
  cur_tag=$(field TAG < "$STATE_DIR/current")
  cur_id=$(field RELEASE_ID < "$STATE_DIR/current")

  if (( force )); then
    log "re-applying $cur_tag"
    compose "$cur_tag" up -d --no-build
    healthy "$cur_tag" || { log "not healthy after re-applying; check deploy/server.env"; exit 1; }
    log "done"; exit 0
  fi

  repo fetch --quiet origin '+refs/heads/main:refs/remotes/origin/main'
  if ! repo fetch --quiet origin '+refs/heads/releases:refs/remotes/origin/releases' 2>/dev/null; then
    # No releases branch means nothing has been released yet. Anything else will show up in the fetch above.
    exit 0
  fi
  local pointer; pointer=$(repo show refs/remotes/origin/releases:live.env)
  commit=$(field COMMIT <<< "$pointer"); id=$(field RELEASE_ID <<< "$pointer")
  [[ $commit =~ ^[0-9a-f]{40}$ && $id =~ ^[0-9-]+$ ]] || { log "ignoring a malformed release record"; exit 1; }

  [[ $id == "$cur_id" ]] && exit 0
  [[ -f $STATE_DIR/failed && $id == "$(cat "$STATE_DIR/failed")" ]] && exit 0
  repo merge-base --is-ancestor "$commit" refs/remotes/origin/main || { log "refusing $commit: it is not on main"; exit 1; }

  log "release $id: $cur_tag -> $commit"
  local svc
  for svc in "${OURS[@]}"; do docker pull --quiet "$IMAGE_PREFIX-$svc:$commit" >/dev/null; done # fails before anything changes

  repo checkout --quiet --detach "$commit"
  if start "$commit" "$commit" "$cur_commit" && healthy "$commit"; then
    save previous "$cur_commit" "$cur_tag" "$cur_id"
    save current "$commit" "$commit" "$id"
    rm -f "$STATE_DIR/failed"
    tidy "$commit" "$cur_tag" || log "could not remove old images; will try again next release"
    log "live: $commit"
  else
    log "release $id did not become healthy; putting $cur_tag back"
    compose "$commit" logs --tail 40 "${OURS[@]}" || true
    echo "$id" > "$STATE_DIR/failed"
    # The compose file stays at the new commit only when the old one predates release images.
    [[ $cur_tag == before-auto ]] || repo checkout --quiet --detach "$cur_commit"
    start "$cur_commit" "$cur_tag" "$commit" || true
    if healthy "$cur_tag"; then log "previous version is running again"; else log "WARNING: previous version is not healthy either"; fi
    exit 1
  fi
}
main "$@"
