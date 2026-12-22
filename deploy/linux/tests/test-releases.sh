#!/usr/bin/env bash
# Offline test of releases_to_remove (lib.sh) on a temp folder tree.
# Run: bash deploy/linux/tests/test-releases.sh
set -u
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export LOKER_ROOT; LOKER_ROOT="$(mktemp -d)"
trap 'rm -rf "$LOKER_ROOT"' EXIT
# shellcheck source=../lib.sh
source "$here/../lib.sh"
mkdir -p "$RELEASES"
fail=0

new_rel() { # name good(1|0) age_minutes
  local d="$RELEASES/$1"
  mkdir -p "$d"
  if [[ "$2" == 1 ]]; then mkdir -p "$d/apps/web/.next"; echo x >"$d/apps/web/.next/BUILD_ID"
  else echo x >"$d/leftover.txt"; fi
  touch -d "$3 minutes ago" "$d"
}
names() { local o=(); while IFS= read -r l; do [[ -n "$l" ]] && o+=("$(basename "$l")"); done; (IFS=,; echo "${o[*]:-}"); }
check() { # want got label
  if [[ "$1" == "$2" ]]; then echo "ok   $3"; else echo "FAIL $3 (want '$1', got '$2')"; fail=$((fail + 1)); fi
}

for n in 1 2 3 4 5; do new_rel "20260101-00$n" 1 600; done
new_rel 20260102-husk-old 0 600
new_rel 20260102-husk-new 0 1
new_rel 20260103-a.failed 0 600
new_rel 20260104-b.failed 0 600

KEEP_RELEASES=3
got="$(releases_to_remove "$RELEASES/20260101-005" | names | tr ',' '\n' | sort | paste -sd,)"
check "20260101-001,20260101-002,20260102-husk-old,20260103-a.failed" "$got" "newest 3 good kept, husks and old failed removed"

got="$(releases_to_remove "$RELEASES/20260101-002" | names | tr ',' '\n' | sort | paste -sd,)"
check "20260102-husk-old,20260103-a.failed" "$got" "current older: it and the one below it stay"

# husks and .failed must not count toward the keep limit
rm -rf "$RELEASES"; mkdir -p "$RELEASES"
new_rel 20260101-001 1 600; new_rel 20260101-002 1 600
new_rel 20260102-zz.failed 0 1; new_rel 20260103-yy 0 1
KEEP_RELEASES=2
got="$(releases_to_remove "$RELEASES/20260101-002" | names)"
check "" "$got" "2 good + husks with keep=2: nothing removed"

exit "$fail"
