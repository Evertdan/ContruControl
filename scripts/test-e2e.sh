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
# Other tests of this computer create and remove Docker networks, and each change would cut the requests
# of a browser that sees them. This one has its own, and reaches the server through the tests.
id=$(docker run -d --init -p "127.0.0.1:$port:3000" --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/node_modules:/work/node_modules:ro" -w /work "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/playwright/cli.js run-server --host 0.0.0.0 --port 3000)
trap 'docker rm -f "$id" >/dev/null' EXIT

for _ in $(seq 60); do
  if docker logs "$id" 2>&1 | grep -q 'Listening on'; then
    PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>' PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$port/" npx playwright test "$@"
    exit
  fi
  sleep 0.5
done
docker logs "$id" >&2 || true
echo "El navegador de pruebas no inició." >&2
exit 1
