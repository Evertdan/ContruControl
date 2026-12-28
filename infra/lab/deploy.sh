#!/usr/bin/env bash
# Sends the working tree to the test environment, builds it there and switches over.
# The database is copied before migrating. If a migration fails, nothing changes; if the
# new release does not answer /api/health, the previous code returns and the database stays.
# Usage: LAB_HOST=<ip> infra/lab/deploy.sh [source-dir]
set -euo pipefail

: "${LAB_HOST:?Set LAB_HOST to the test host address}"
key=${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}
src=$(cd "${1:-$(dirname "$0")/../..}" && pwd)
[[ -f $src/package.json ]] || { echo "No package.json in $src: nothing to deploy yet" >&2; exit 1; }

ssh_opts=(-i "$key" -o IdentitiesOnly=yes -o IdentityAgent=none)
release=$(date -u +%Y%m%d%H%M%S)
dir=/srv/contrucontrol/releases/$release
version=$(git -C "$src" rev-parse --short HEAD 2>/dev/null || echo "$release")

rsync -az -e "ssh ${ssh_opts[*]}" \
  --exclude .git --exclude node_modules --exclude .next --exclude '.env*' --exclude docs/maquetado \
  "$src/" "root@$LAB_HOST:$dir/"

ssh "${ssh_opts[@]}" "root@$LAB_HOST" bash -s -- "$dir" "$version" <<'REMOTE'
set -euo pipefail
dir=$1
version=$2
current=/srv/contrucontrol/current
previous=$(readlink -f "$current" || true)
# A release that was not published leaves no code behind; its database copy stays.
trap '[[ $(readlink -f "$current") == "$dir" ]] || rm -rf "$dir"' EXIT
chown -R contrucontrol:contrucontrol "$dir"

# The secret of the sessions is born in the server and never leaves it.
grep -q '^BETTER_AUTH_SECRET=.' /etc/contrucontrol/env || echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" >> /etc/contrucontrol/env

# So are the keys that let a phone receive notices.
grep -q '^VAPID_PRIVATE_KEY=.' /etc/contrucontrol/env || node -e '
  const { publicKey, privateKey } = require("node:crypto").generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]).toString("base64url");
  console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${point}\nVAPID_PRIVATE_KEY=${privateKey.export({ format: "jwk" }).d}`);
' >> /etc/contrucontrol/env

# The database owner cannot read past row security, so the copy uses the system account.
backups=/var/backups/contrucontrol
install -d -m 700 -o postgres -g postgres "$backups"
copy=$backups/$(basename "$dir").dump
runuser -u postgres -- pg_dump -Fc -f "$copy.partial" contrucontrol
mv "$copy.partial" "$copy"
rm -f "$backups"/*.partial
find "$backups" -name '*.dump' | sort -r | tail -n +6 | xargs -r rm -f

runuser -u contrucontrol -- bash -c '
  set -euo pipefail
  cd "$1"
  NODE_ENV=development npm ci --no-audit --no-fund
  set -a; . /etc/contrucontrol/env; set +a
  APP_VERSION=$2 npm run build
  npm run db:migrate --if-present
  if [[ ${DEMO_DATA:-} == yes ]]; then npm run db:seed; fi
' _ "$dir" "$version"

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
