#!/usr/bin/env bash
# Deploys a commit (HEAD, or the one in LAB_REF) to the test environment, opens it on the Android
# phone and on a desktop browser, and keeps the screenshots as evidence.
# Usage: LAB_HOST=<ip> ANDROID_HOST=<ip> infra/lab/check.sh [--publish] [/path ...]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

: "${LAB_HOST:?Set LAB_HOST to the test host address}"
: "${ANDROID_HOST:?Set ANDROID_HOST to the Android phone address}"
publish=false
[[ ${1:-} != --publish ]] || { publish=true; shift; }
paths=("${@:-/}")

ref=${LAB_REF:-HEAD}
tree=$(git rev-parse "$ref^{tree}")
grep -qx "$tree" "$(git rev-parse --git-common-dir)/verified-trees" || { echo "Primero ejecuta scripts/verify.sh." >&2; exit 1; }

out=$PWD/.lab/$tree
work=$(mktemp -d)
mkdir -p "$out"
cleanup() {
  [[ -z ${browser:-} ]] || docker stop -t 1 "$browser" >/dev/null
  [[ ! -S $work/ssh ]] || ssh -S "$work/ssh" -O exit phone 2>/dev/null
  [[ ! -S $work/mail ]] || ssh -S "$work/mail" -O exit mail 2>/dev/null
  git worktree remove --force "$work/evidence" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

# Agents share this lab: hold the turn from the deploy until the last screenshot.
lab=(ssh -i "${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}" -o IdentitiesOnly=yes -o IdentityAgent=none -o ServerAliveInterval=15 "root@$LAB_HOST")
echo "Esperando turno en el laboratorio..."
coproc turn { "${lab[@]}" 'flock -w 1800 /run/lock/contrucontrol-lab sh -c "echo ok; cat >/dev/null"'; }
turn_pid=$!
read -r _ <&"${turn[0]}" || { echo "No se obtuvo el turno del laboratorio." >&2; exit 1; }

mkdir "$work/source"
git archive "$ref" | tar -x -C "$work/source"
deployed=$(infra/lab/deploy.sh "$work/source" | tee /dev/stderr | tail -n 1)

free_port() { node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})"; }
ADB_PORT=$(free_port)
port=$(free_port)
MAIL_PORT=$(free_port)
ssh -fN -M -S "$work/ssh" -i "${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}" -o IdentitiesOnly=yes -o IdentityAgent=none \
  -o ExitOnForwardFailure=yes -L "127.0.0.1:$ADB_PORT:127.0.0.1:5037" "root@$ANDROID_HOST"
"${lab[@]}" -fN -M -S "$work/mail" -o ExitOnForwardFailure=yes -L "127.0.0.1:$MAIL_PORT:127.0.0.1:8025"

version=$(node -p "require('@playwright/test/package.json').version")
# In a network of its own, like in scripts/test-e2e.sh.
browser=$(docker run -d --rm --init -p "127.0.0.1:$port:3000" --ipc host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD/node_modules:/work/node_modules:ro" -w /work "mcr.microsoft.com/playwright:v$version-noble" \
  node node_modules/playwright/cli.js run-server --host 0.0.0.0 --port 3000)
timeout 30 bash -c "until docker logs $browser 2>&1 | grep -q 'Listening on'; do sleep 0.5; done"

ADB_PORT=$ADB_PORT MAIL_PORT=$MAIL_PORT DESKTOP_WS=ws://127.0.0.1:$port/ LAB_HOST=$LAB_HOST OUT=$out \
  timeout --foreground -k 30s 15m node infra/lab/evidence.mjs "${paths[@]}" || {
  status=$?
  # 124: the time is over. 137: it was killed, also when it ignored the first signal.
  if ((status == 124 || status == 137)); then
    echo "La toma de capturas se cortó: pasó de 15 minutos o el sistema la detuvo. No se registró ni se publicó nada. Repite la prueba." >&2
  fi
  exit 1
}
# shellcheck disable=SC2016 # expanded on the lab host
live=$("${lab[@]}" 'basename "$(readlink -f /srv/contrucontrol/current)"')
if [[ $deployed != "deployed $live" ]] || ! kill -0 "$turn_pid" 2>/dev/null; then
  echo "Otro despliegue cambió el laboratorio durante la prueba. Repítela." >&2
  exit 1
fi
echo "$tree" >>"$(git rev-parse --git-common-dir)/lab-trees"
echo "Capturas en $out"
$publish || exit 0

# Screenshots live in their own branch, so they never add weight to main.
git fetch -q origin evidencias
git worktree add -q --detach "$work/evidence" origin/evidencias
mkdir -p "$work/evidence/$tree"
cp "$out"/*.png "$work/evidence/$tree/"
git -C "$work/evidence" add .
git -C "$work/evidence" diff --cached --quiet || git -C "$work/evidence" commit -qm "docs: add lab evidence for $tree"
git -C "$work/evidence" push -q origin HEAD:evidencias
base=$(git remote get-url origin | sed -E 's#^(git@github.com:|https://github.com/)##; s#\.git$##')
printf "\nPega esto en el PR:\n\nLaboratorio: \`%s\`\n\n" "$tree"
for file in "$out"/*.png; do
  name=$(basename "$file" .png)
  printf '![%s](https://raw.githubusercontent.com/%s/evidencias/%s/%s.png)\n' "$name" "$base" "$tree" "$name"
done
