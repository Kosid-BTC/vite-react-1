#!/usr/bin/env bash
# Production ancestry contract: never infer approval from a matching tree or PR merge ref.
set -euo pipefail
expected="${1:?full expected release SHA required}"
[[ "$expected" =~ ^[0-9a-f]{40}$ ]] || { echo "RELEASE_ANCESTRY=INVALID_SHA" >&2; exit 2; }
actual="$(git rev-parse HEAD)"
[[ "$actual" == "$expected" ]] || { echo "RELEASE_ANCESTRY=CHECKOUT_MISMATCH expected=$expected actual=$actual" >&2; exit 2; }
[[ "$(git rev-parse --is-shallow-repository)" == false ]] || { echo "RELEASE_ANCESTRY=SHALLOW_HISTORY" >&2; exit 2; }
# Keep the existing required integration branch. Fetch the full graph into the exact tracking ref.
git fetch --no-tags origin '+refs/heads/feat/marketing-os-phase1:refs/remotes/origin/feat/marketing-os-phase1'
integration="$(git rev-parse --verify 'refs/remotes/origin/feat/marketing-os-phase1^{commit}')"
[[ "$(git rev-parse --is-shallow-repository)" == false ]] || { echo "RELEASE_ANCESTRY=SHALLOW_HISTORY" >&2; exit 2; }
if git merge-base --is-ancestor "$expected" "$integration"; then
  echo "PRODUCTION_RELEASE_SHA_VERIFIED=$expected"
  echo "RELEASE_INTEGRATION_SHA=$integration"
else
  rc=$?
  echo "RELEASE_ANCESTRY=FAIL candidate=$expected integration=$integration git_exit=$rc" >&2
  exit "$rc"
fi
