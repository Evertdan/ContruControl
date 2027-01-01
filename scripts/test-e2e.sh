#!/usr/bin/env bash
# Runs the browser tests with the official Playwright image, so no machine needs
# browsers or system libraries. The server listens only on this computer.
# With arguments it runs only those specs; with an option, exactly what it says, in one step.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

version=$(node -p "require('@playwright/test/package.json').version")
free_port() { node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
port=$(free_port)
E2E_PORT=$(free_port)
export E2E_PORT
# Other tests of this computer create and remove Docker networks, and each change would cut the requests
# of a browser that sees them. This one has its own, and reaches the server through the tests.
id=$(docker run -d --init -p "127.0.0.1:$port:3000" --ipc host --tmpfs /tmp:exec,mode=1777 --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/node_modules:/work/node_modules:ro" -w /work "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/playwright/cli.js run-server --host 0.0.0.0 --port 3000)
trap 'docker rm -f "$id" >/dev/null' EXIT

for _ in $(seq 60); do
  if docker logs "$id" 2>&1 | grep -q 'Listening on'; then
    export PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>' PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$port/"
    # slow-phone.spec.ts measures time, and another test beside it would use the same processor: it goes alone, at the end.
    together=() alone=()
    for one in "$@"; do
      if [[ $one == -* ]]; then together=("$@") alone=(); break; fi
      if [[ $one == *slow-phone* ]]; then alone+=("$one"); else together+=("$one"); fi
    done
    failed=0
    if [ $# -eq 0 ]; then
      alone=(slow-phone)
      E2E_WITHOUT_SLOW_PHONE=1 npx playwright test || failed=1
    elif [ ${#together[@]} -gt 0 ]; then
      npx playwright test "${together[@]}" || failed=1
    fi
    # Both always run, each with its own folder of results: the second would erase the ones of the first.
    if [ ${#alone[@]} -gt 0 ]; then npx playwright test "${alone[@]}" --workers=1 --output=test-results/alone || failed=1; fi
    exit "$failed"
  fi
  sleep 0.5
done
docker logs "$id" >&2 || true
echo "El navegador de pruebas no inició." >&2
exit 1
