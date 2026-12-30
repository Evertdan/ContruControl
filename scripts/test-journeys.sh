#!/usr/bin/env bash
# Runs the critical journeys in the official Playwright image, against the app already built and
# services that end with it: tests/journeys/setup.ts starts them. Everything listens only on this computer.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

[[ -f .next/BUILD_ID ]] || { echo "Falta compilar la aplicación: ejecuta npm run build." >&2; exit 1; }
version=$(node -p "require('@playwright/test/package.json').version")
free_port() { node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
port=$(free_port)
JOURNEYS_PORT=$(free_port)
JOURNEYS_DIR=$(mktemp -d)
export JOURNEYS_PORT JOURNEYS_DIR
label="contrucontrol.journeys=$(basename "$JOURNEYS_DIR")"
tests=
# shellcheck disable=SC2329 # the trap calls it
clean() {
  if [[ $tests ]]; then kill -- "-$tests" 2>/dev/null || true; fi
  docker ps -aq --filter "label=$label" | xargs -r docker rm -fv >/dev/null || true
  rm -rf "$JOURNEYS_DIR"
}
trap clean EXIT
trap 'exit 130' INT TERM

# Whatever the tests start also carries the label, so an interrupted run leaves nothing behind.
mkdir "$JOURNEYS_DIR/bin"
cat >"$JOURNEYS_DIR/bin/docker" <<SHIM
#!/bin/sh
if [ "\$1" = run ]; then shift; set -- run --label "$label" "\$@"; fi
exec "$(command -v docker)" "\$@"
SHIM
chmod +x "$JOURNEYS_DIR/bin/docker"
export PATH="$JOURNEYS_DIR/bin:$PATH"

# Like scripts/test-e2e.sh: its own network, and the server is reached through the tests.
id=$(docker run -d --init -p "127.0.0.1:$port:3000" --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/node_modules:/work/node_modules:ro" -w /work "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/playwright/cli.js run-server --host 0.0.0.0 --port 3000)

for _ in $(seq 60); do
  if docker logs "$id" 2>&1 | grep -q 'Listening on'; then
    # In its own group, so stopping also reaches the app that the tests start.
    PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>' PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$port/" \
      setsid npx playwright test --config playwright.journeys.config.ts "$@" &
    tests=$!
    wait "$tests" && exit
    code=$?
    # What the app said, without the requests that went well.
    grep -sv '"level":"info"' "$JOURNEYS_DIR/app.log" | tail -n 40 >&2 || true
    exit "$code"
  fi
  sleep 0.5
done
docker logs "$id" >&2 || true
echo "El navegador de pruebas no inició." >&2
exit 1
