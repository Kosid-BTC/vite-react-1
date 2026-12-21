#!/usr/bin/env bash
set -euo pipefail
guard="$(cd "$(dirname "$0")" && pwd)/assert-release-ancestry.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git init -q --bare "$tmp/remote.git"
git init -q -b feat/marketing-os-phase1 "$tmp/work"
cd "$tmp/work"
git config user.name 'Fixture Test'
git config user.email 'fixture@example.invalid'
git remote add origin "$tmp/remote.git"
git commit -q --allow-empty -m base
base="$(git rev-parse HEAD)"
git push -q origin HEAD:refs/heads/feat/marketing-os-phase1
git switch -q -c candidate
git commit -q --allow-empty -m candidate
candidate="$(git rev-parse HEAD)"
expect_fail() {
  local expected_code="$1" pattern="$2" sha="$3" output rc=0
  output="$(bash "$guard" "$sha" 2>&1)" || rc=$?
  [[ "$rc" == "$expected_code" && "$output" == *"$pattern"* ]] || { printf '%s\n' "$output"; exit 1; }
  echo "PASS: $pattern"
}
expect_fail 1 'RELEASE_ANCESTRY=FAIL' "$candidate"
expect_fail 2 'RELEASE_ANCESTRY=CHECKOUT_MISMATCH' "$base"
expect_fail 2 'RELEASE_ANCESTRY=INVALID_SHA' "HEAD"
git switch -q feat/marketing-os-phase1
git commit -q --allow-empty -m integration-only
git merge -q --no-ff candidate -m 'approved fixture merge'
git push -q origin HEAD:refs/heads/feat/marketing-os-phase1
git switch -q --detach "$candidate"
bash "$guard" "$candidate" | grep -q "PRODUCTION_RELEASE_SHA_VERIFIED=$candidate"
echo 'PASS: exact candidate included by ancestry-preserving merge; refreshed stale tracking ref'
git clone -q --depth=1 --branch feat/marketing-os-phase1 "file://$tmp/remote.git" "$tmp/shallow"
(cd "$tmp/shallow"; expect_fail 2 'RELEASE_ANCESTRY=SHALLOW_HISTORY' "$(git rev-parse HEAD)")
echo 'ANCESTRY_REGRESSION=PASS (5 cases; synthetic Git only)'
