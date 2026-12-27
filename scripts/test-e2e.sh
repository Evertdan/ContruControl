#!/usr/bin/env bash
# Runs the browser tests with the official Playwright image, so no machine needs
# browsers or system libraries. The server listens only on this computer.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

version=$(node -p "require('@playwright/test/package.json').version")
free_port() { node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
port=$(free_port)
E2E_PORT=$(free_port)
export E2E_PORT
id=$(docker run -d --init --network host --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/node_modules:/work/node_modules:ro" -w /work "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/playwright/cli.js run-server --host 127.0.0.1 --port "$port")
trap 'docker rm -f "$id" >/dev/null' EXIT

for _ in $(seq 60); do
  if docker logs "$id" 2>&1 | grep -q 'Listening on'; then
    PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$port/" npx playwright test "$@"
    exit
  fi
  sleep 0.5
done
docker logs "$id" >&2 || true
echo "El navegador de pruebas no inició." >&2
exit 1
