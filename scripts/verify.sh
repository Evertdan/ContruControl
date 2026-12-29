#!/usr/bin/env bash
# Runs every check on the committed content. On success it records the tested
# tree, which the pre-push hook and the pull request policy both require.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [[ -n $(git status --porcelain) ]]; then
  echo "Hay cambios sin commit: solo se puede probar lo que se va a subir." >&2
  exit 1
fi

# Record this tree only if it is still the current one when the checks finish.
tree=$(git rev-parse 'HEAD^{tree}')

mapfile -t shell_files < <(git ls-files '*.sh' '.githooks/*')
if command -v shellcheck >/dev/null; then
  shellcheck "${shell_files[@]}"
else
  docker run --rm -v "$PWD:/mnt:ro" koalaman/shellcheck:v0.11.0 "${shell_files[@]}"
fi
# Some of the checks below use the dependencies of the application.
if [[ -f package.json ]]; then npm ci --no-audit --no-fund; fi
node --test scripts/*.test.mjs
node scripts/check-links.mjs
node scripts/check-coverage.mjs

# The application adds these scripts in CC-001. None of them is optional.
if [[ -f package.json ]]; then
  # These do not depend on each other. Every one must pass.
  tasks=(lint typecheck test test:integration audit check-secrets)
  pids=()
  for task in "${tasks[@]}"; do
    case $task in
      audit) npm audit --audit-level=high & ;;
      check-secrets) scripts/check-secrets.sh & ;;
      *) npm run "$task" & ;;
    esac
    pids+=($!)
  done
  failed=()
  for i in "${!tasks[@]}"; do
    wait "${pids[$i]}" || failed+=("${tasks[$i]}")
  done
  if ((${#failed[@]})); then
    echo "Fallaron: ${failed[*]}" >&2
    exit 1
  fi
  npm run test:e2e
  # With the app that the previous one built.
  npm run test:journeys
fi

if [[ -n $(git status --porcelain) ]]; then
  echo "Las pruebas modificaron archivos: haz commit o corrígelas." >&2
  exit 1
fi

if [[ $(git rev-parse 'HEAD^{tree}') != "$tree" ]]; then
  echo "El contenido cambió durante las pruebas: vuelve a ejecutar scripts/verify.sh." >&2
  exit 1
fi

# CI may test a merge with main, so its tree is not evidence for the pull request.
if [[ ${CI:-} == true ]]; then
  echo "Todo pasó. Con CI=true no se registra el árbol; para subir una rama, ejecuta: CI= scripts/verify.sh"
  exit 0
fi

echo "$tree" >>"$(git rev-parse --git-common-dir)/verified-trees"
printf "\nTodo pasó. Pega esta línea en el PR:\n\nÁrbol probado: \`%s\`\n" "$tree"
