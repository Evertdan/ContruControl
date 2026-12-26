#!/usr/bin/env bash
# Sends the working tree to the test environment, builds it there and switches over.
# If the new release does not answer /api/health, the previous one is restored.
# Usage: LAB_HOST=<ip> infra/lab/deploy.sh [source-dir]
set -euo pipefail

: "${LAB_HOST:?Set LAB_HOST to the test host address}"
key=${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}
src=$(cd "${1:-$(dirname "$0")/../..}" && pwd)
[[ -f $src/package.json ]] || { echo "No package.json in $src: nothing to deploy yet" >&2; exit 1; }

ssh_opts=(-i "$key" -o IdentitiesOnly=yes -o IdentityAgent=none)
release=$(date -u +%Y%m%d%H%M%S)
dir=/srv/contrucontrol/releases/$release

rsync -az -e "ssh ${ssh_opts[*]}" \
  --exclude .git --exclude node_modules --exclude .next --exclude '.env*' --exclude docs/maquetado \
  "$src/" "root@$LAB_HOST:$dir/"

ssh "${ssh_opts[@]}" "root@$LAB_HOST" bash -s -- "$dir" <<'REMOTE'
set -euo pipefail
dir=$1
current=/srv/contrucontrol/current
previous=$(readlink -f "$current" || true)
chown -R contrucontrol:contrucontrol "$dir"

runuser -u contrucontrol -- bash -c '
  set -euo pipefail
  cd "$1"
  NODE_ENV=development npm ci --no-audit --no-fund
  set -a; . /etc/contrucontrol/env; set +a
  npm run build
  npm run db:migrate --if-present
' _ "$dir"

healthy() {
  for _ in $(seq 30); do
    curl -fs -m 3 -o /dev/null http://127.0.0.1:3000/api/health && return 0
    sleep 1
  done
  return 1
}

ln -sfn "$dir" "$current"
systemctl restart contrucontrol
if ! healthy; then
  journalctl -u contrucontrol -n 30 --no-pager >&2
  if [[ -n $previous && -d $previous && $previous != "$current" ]]; then
    ln -sfn "$previous" "$current"
    systemctl restart contrucontrol
    echo "Release failed: restored $(basename "$previous")" >&2
  else
    systemctl stop contrucontrol
    echo "Release failed: there is no previous release to restore" >&2
  fi
  exit 1
fi
# Keep the five newest releases.
ls -1d /srv/contrucontrol/releases/* | sort -r | tail -n +6 | xargs -r rm -rf
echo "deployed $(basename "$dir")"
REMOTE
