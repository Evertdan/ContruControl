#!/usr/bin/env bash
# Looks for passwords, tokens and keys in every commit of the branch, merges included. A
# secret that was removed later is still public, so the whole history is read.
# After changing a leaked secret in its service, or for a false alarm, a reviewed
# .gitleaks.toml can allow that exact value: https://github.com/gitleaks/gitleaks#configuration
set -euo pipefail
image=ghcr.io/gitleaks/gitleaks@sha256:691af3c7c5a48b16f187ce3446d5f194838f91238f27270ed36eef6359a574d9 # v8.30.0
leak=99
options=()
config=()
if [[ -f .gitleaks.toml ]]; then
  options=(-v "$PWD/.gitleaks.toml:/gitleaks.toml:ro")
  config=(--config /gitleaks.toml)
fi
status=0
git log -p --diff-merges=first-parent --no-color HEAD |
  docker run --rm -i "${options[@]}" "$image" stdin --redact --no-banner --no-color --exit-code "$leak" "${config[@]}" || status=$?
if ((status == leak)); then
  echo "Hay secretos en los commits. Cámbialos en su servicio: borrarlos del código no basta." >&2
  exit 1
elif ((status)); then
  echo "No se pudo buscar secretos (código $status). Revisa que Docker funcione." >&2
  exit 1
fi
