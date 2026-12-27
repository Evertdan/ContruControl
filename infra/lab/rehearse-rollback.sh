#!/usr/bin/env bash
# Proves that a bad release does not take the test environment down: one that does not
# answer, and one whose migration fails. Deploy a good release first.
# Usage: LAB_HOST=<ip> infra/lab/rehearse-rollback.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
: "${LAB_HOST:?Set LAB_HOST to the test host address}"
remote() { ssh -i "${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}" -o IdentitiesOnly=yes -o IdentityAgent=none "root@$LAB_HOST" "$@"; }
state() {
  remote 'readlink -f /srv/contrucontrol/current
    runuser -u postgres -- psql -qAtd contrucontrol -c "select count(*) from drizzle.__drizzle_migrations"
    curl -fsS -m 3 http://127.0.0.1:3000/api/health'
}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive --format=tar HEAD | tar -x -C "$work"
before=$(state)

expect_rejected() {
  local name=$1 message=$2 started=$SECONDS output
  if output=$(LAB_HOST=$LAB_HOST infra/lab/deploy.sh "$work" 2>&1); then
    echo "Se publicó una versión que debía fallar: $name" >&2
    exit 1
  fi
  if ! grep -q "$message" <<<"$output"; then
    tail -n 20 <<<"$output" >&2
    echo "Falló por otro motivo: $name" >&2
    exit 1
  fi
  if [[ $(state) != "$before" ]]; then
    echo "El ambiente no quedó como estaba: $name" >&2
    exit 1
  fi
  echo "Correcto en $((SECONDS - started)) s: $name"
}

last=$(node -p "require('$work/db/migrations/meta/_journal.json').entries.at(-1).tag")
echo 'SELECT 1 / 0;' >"$work/db/migrations/9999_broken.sql"
node -e "
  const file = '$work/db/migrations/meta/_journal.json', journal = require(file);
  journal.entries.push({ ...journal.entries.at(-1), idx: journal.entries.length, when: Date.now(), tag: '9999_broken' });
  require('fs').writeFileSync(file, JSON.stringify(journal));"
expect_rejected "migración que falla después de $last" 'division by zero'

rm "$work/db/migrations/9999_broken.sql"
git show HEAD:db/migrations/meta/_journal.json >"$work/db/migrations/meta/_journal.json"
echo "export const GET = () => new Response(null, { status: 500 });" >"$work/app/api/health/route.ts"
expect_rejected 'versión que no responde' 'Release failed: restored'
