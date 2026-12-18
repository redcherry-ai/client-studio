#!/usr/bin/env bash
# One-time setup on the server: from here on it collects approved releases by itself.
# Run once from the repository folder:  sudo bash deploy/updater/install.sh
# It asks for a GitHub token (classic, read:packages only), typed or pasted into a hidden prompt.
# Safe to run again, for example to replace the token.
set -euo pipefail
main() {
  [[ $(id -u) == 0 ]] || { echo "Please run with sudo." >&2; exit 1; }
  local repo owner state=/var/lib/client-studio-updater prefix=ghcr.io/redcherry-ai/client-studio running svc user token profile commit id
  repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
  owner=$(stat -c %U "$repo")
  [[ -f $repo/deploy/server.env ]] || { echo "deploy/server.env is missing in $repo" >&2; exit 1; }
  running=" $(docker ps --format '{{.Names}}' | tr '\n' ' ') "
  for svc in app scan-worker ops; do
    [[ $running == *" client-studio-$svc-1 "* ]] || { echo "client-studio-$svc-1 is not running. Start the portal first; nothing was changed." >&2; exit 1; }
  done
  if [[ $running == *" client-studio-cloudflared-1 "* ]]; then profile=tunnel; else profile=web; fi
  echo "Checking that $owner can read the code from GitHub…"
  sudo -H -u "$owner" git -C "$repo" fetch --quiet origin main

  install -d -m 700 -o "$owner" "$state"
  read -rp "GitHub username that owns the token: " user
  read -rsp "Token (hidden): " token; echo
  printf '%s' "$token" | DOCKER_CONFIG="$state/docker" docker login ghcr.io --username "$user" --password-stdin >/dev/null
  unset token

  echo "$profile" > "$state/profile"
  if [[ ! -f $state/current ]]; then
    # Keep what is running now, so the first automatic release can be undone.
    for svc in app scan-worker ops; do
      id=$(docker inspect -f '{{.Image}}' "client-studio-$svc-1")
      docker tag "$id" "$prefix-$svc:before-auto"
    done
    commit=$(sudo -H -u "$owner" git -C "$repo" rev-parse HEAD)
    printf 'COMMIT=%s\nTAG=before-auto\nRELEASE_ID=0\n' "$commit" > "$state/current"
  fi
  chown -R "$owner" "$state"

  cat > /etc/systemd/system/client-studio-updater.service <<UNIT
[Unit]
Description=Client Studio: collect the approved release
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=$owner
SupplementaryGroups=docker
Environment=STATE_DIR=$state DOCKER_CONFIG=$state/docker
ExecStart=/usr/bin/env bash "$repo/deploy/updater/update.sh"
TimeoutStartSec=30min
UNIT
  cat > /etc/systemd/system/client-studio-updater.timer <<'UNIT'
[Unit]
Description=Client Studio: check for an approved release every two minutes

[Timer]
OnBootSec=2min
OnUnitInactiveSec=2min

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now client-studio-updater.timer
  systemctl start client-studio-updater.service
  echo "Done. This server now collects approved releases automatically. You can close the terminal."
}
main "$@"
