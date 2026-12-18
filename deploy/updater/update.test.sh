#!/usr/bin/env bash
# Tests the server updater and release scripts with real git repositories and a stand-in for Docker.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
export GIT_CONFIG_GLOBAL=$t/gitconfig GIT_CONFIG_NOSYSTEM=1
git config --global user.name test; git config --global user.email test@example.test; git config --global init.defaultBranch main
fails=0
check() { if [[ $2 == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: expected '$3', got '$2'"; fails=1; fi; }

# Stand-in for docker: remembers the running tag; images listed in $t/bad never become healthy.
mkdir -p "$t/bin"
cat > "$t/bin/docker" <<'D'
#!/usr/bin/env bash
echo "${RELEASE_TAG:-} $*" >> "$FAKE/calls"
case "$1" in
  pull) ! grep -qx "${*: -1}" "$FAKE/missing" 2>/dev/null ;;
  compose) if [[ " $* " == *" up "* ]]; then echo "$RELEASE_TAG" > "$FAKE/running"; elif [[ " $* " == *" ps "* ]]; then echo "id-${*: -1}"; fi ;;
  inspect) if [[ $* == *RestartCount* ]]; then echo 0
    elif [[ $* == *id-app* ]]; then if grep -qx "$(cat "$FAKE/running")" "$FAKE/bad" 2>/dev/null; then echo running/unhealthy; else echo running/healthy; fi
    else echo running/none; fi ;;
  image) [[ $2 == ls ]] && cat "$FAKE/tags" 2>/dev/null ;;
esac
D
chmod +x "$t/bin/docker"
export FAKE=$t PATH=$t/bin:$PATH STATE_DIR=$t/state HEALTH_SECONDS=1 POLL_SECONDS=0.2

git init -q --bare "$t/origin.git"
git clone -q "$t/origin.git" "$t/dev" 2>/dev/null
mkdir -p "$t/dev/deploy"; cp -R "$here/deploy/updater" "$t/dev/deploy/"; cp "$here/deploy/Caddyfile" "$here/deploy/server.compose.yml" "$t/dev/deploy/"
commit() { echo "$1" > "$t/dev/note"; git -C "$t/dev" add -A; git -C "$t/dev" commit -qm "$1"; git -C "$t/dev" push -q origin HEAD:main; git -C "$t/dev" rev-parse HEAD; }
release() { (cd "$t/dev" && bash "$here/scripts/release/point-live.sh" "$1" "$2" "release $2" >/dev/null); }
c0=$(commit zero)
git clone -q "$t/origin.git" "$t/server"; touch "$t/server/deploy/server.env"
mkdir "$STATE_DIR"; echo web > "$STATE_DIR/profile"
printf 'COMMIT=%s\nTAG=before-auto\nRELEASE_ID=0\n' "$c0" > "$STATE_DIR/current"; echo before-auto > "$t/running"
update() { set +e; bash "$t/server/deploy/updater/update.sh" "$@" > "$t/out" 2>&1; rc=$?; set -e; }

update; check "nothing released yet: does nothing" "$rc $(cat "$t/running")" "0 before-auto"

c1=$(commit one); echo "$c1" > "$t/bad"; release "$c1" 1-1; update
check "first release unhealthy: original version put back" "$rc $(cat "$t/running")" "1 before-auto"
: > "$t/calls"; update; check "a failed release is not retried" "$rc $(grep -c ' up ' "$t/calls" || true)" "0 0"

: > "$t/bad"; release "$c1" 1-2; update
check "same version released again: goes live" "$rc $(cat "$t/running") $(git -C "$t/server" rev-parse HEAD)" "0 $c1 $c1"
: > "$t/calls"; update; check "already live: does nothing" "$rc $(grep -c ' up ' "$t/calls" || true)" "0 0"

c2=$(commit two); update; check "a change on main alone is not released" "$(cat "$t/running")" "$c1"
echo "ghcr.io/redcherry-ai/client-studio-ops:$c2" > "$t/missing"; release "$c2" 2-1; update
check "image cannot be collected: live version untouched" "$rc $(cat "$t/running") $(git -C "$t/server" rev-parse HEAD)" "1 $c1 $c1"
: > "$t/missing"; printf '%s\n' "$c2" "$c1" before-auto > "$t/tags"; update
check "image available again: goes live by itself" "$rc $(cat "$t/running")" "0 $c2"
check "old images removed, previous kept" "$(grep -c 'image rm.*before-auto' "$t/calls") $(grep -c "image rm.*$c1" "$t/calls" || true)" "3 0"

echo "# changed" >> "$t/dev/deploy/Caddyfile"; c3=$(commit three); echo "$c3" > "$t/bad"; release "$c3" 3-1; : > "$t/calls"; update
check "unhealthy release: previous version and files put back" "$rc $(cat "$t/running") $(git -C "$t/server" rev-parse HEAD)" "1 $c2 $c2"
check "front door refreshed when its settings change" "$(grep -c 'force-recreate caddy' "$t/calls")" "2"

git -C "$t/dev" checkout -q -b side; echo x > "$t/dev/x"; git -C "$t/dev" add -A; git -C "$t/dev" commit -qm side; git -C "$t/dev" push -q origin side
side=$(git -C "$t/dev" rev-parse HEAD); git -C "$t/dev" checkout -q main; git -C "$t/server" fetch -q origin side
release "$side" 4-1; update; check "a version not on main is refused" "$rc $(cat "$t/running")" "1 $c2"

: > "$t/bad"; release "$c2" 5-1
back=$(cd "$t/dev" && bash "$here/scripts/release/pick-rollback.sh" "$c1"); check "roll back to a chosen release" "$back" "$c1"
release "$back" 6-1; update; check "rollback goes live" "$rc $(cat "$t/running")" "0 $c1"
back=$(cd "$t/dev" && bash "$here/scripts/release/pick-rollback.sh" ""); check "roll back with no choice takes the previous release" "$back" "$c2"
check "a version never released cannot be rolled back to" "$(cd "$t/dev" && bash "$here/scripts/release/pick-rollback.sh" "$c0" 2>/dev/null || echo refused)" "refused"
update --force; check "re-apply after editing settings" "$rc $(cat "$t/running")" "0 $c1"
check "releases branch holds only the release record" "$(git -C "$t/origin.git" ls-tree --name-only releases | xargs)" "live.env"
exit $fails
