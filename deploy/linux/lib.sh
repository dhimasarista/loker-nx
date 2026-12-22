#!/usr/bin/env bash
# Shared helpers for first-run.sh, deploy.sh and rollback.sh. Sourced, not run.
#
# Layout under LOKER_ROOT:
#   repo/                 git clone, only used as the source of releases
#   releases/<id>/        one built copy per deploy (<timestamp>-<commit>)
#   current -> releases/  the release pm2 runs; moved only after a health check
#   shared/.env           secrets and settings, shared by every release
#   shared/data/          loker.db and its backups, shared by every release
#   logs/                 pm2 stdout and stderr

LOKER_ROOT="${LOKER_ROOT:-$HOME/loker-app}"
LOKER_REPO_URL="${LOKER_REPO_URL:-https://github.com/dhimasarista/loker-nx.git}"
APP_NAME="${APP_NAME:-loker-web}"
KEEP_RELEASES="${KEEP_RELEASES:-3}"
HEALTH_PATH="${HEALTH_PATH:-/api/hmi/lockers}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-45}"

REPO="$LOKER_ROOT/repo"
RELEASES="$LOKER_ROOT/releases"
SHARED="$LOKER_ROOT/shared"
CURRENT="$LOKER_ROOT/current"
BACKUPS="$SHARED/data/backups"

export LOKER_ROOT APP_NAME

log() { printf '\033[1m[loker]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[loker] WARN:\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m[loker] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "'$1' not found. $2"; }

check_tools() {
  need git "Install git."
  need curl "Install curl."
  need tar "Install tar."
  need flock "Install util-linux."
  need node "Install Node.js 26 or newer (node:sqlite is required)."
  need pnpm "Install pnpm: npm install -g pnpm"
  need pm2 "Install pm2: npm install -g pm2"
  node -e 'process.exit(parseInt(process.versions.node, 10) >= 26 ? 0 : 1)' ||
    die "Node.js $(node -v) is too old. loker-nx needs Node.js 26 or newer."
}

# env_value KEY FILE: last KEY=value in FILE (never `source` the file: values
# such as MAIL_FROM=Loker <a@b> are not shell syntax).
env_value() {
  grep -E "^$1=" "$2" 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '\r'
}

app_port() {
  local p
  p="$(env_value PORT "$SHARED/.env")"
  echo "${p:-3000}"
}

# health_check PORT: the app answers /login and HEALTH_PATH within HEALTH_TIMEOUT s.
health_check() {
  local port="$1" deadline=$((SECONDS + HEALTH_TIMEOUT))
  while ((SECONDS < deadline)); do
    if curl -fs -o /dev/null --max-time 5 "http://127.0.0.1:$port/login" &&
      curl -fs -o /dev/null --max-time 5 "http://127.0.0.1:$port$HEALTH_PATH"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# (Re)start pm2 from the ecosystem file of the release that `current` points to.
pm2_apply() {
  pm2 startOrReload "$CURRENT/deploy/pm2/ecosystem.config.cjs" --update-env >/dev/null ||
    die "pm2 could not start $APP_NAME"
  pm2 save >/dev/null 2>&1 || true
}

# Atomic switch of `current` to a release directory.
switch_current() {
  ln -sfn "$1" "$LOKER_ROOT/current.tmp"
  mv -Tf "$LOKER_ROOT/current.tmp" "$CURRENT"
}

# Consistent snapshot of the live database (VACUUM INTO works while the app writes).
backup_db() {
  local db="$SHARED/data/loker.db" out
  [[ -f "$db" ]] || return 0
  mkdir -p "$BACKUPS"
  out="$BACKUPS/pre-deploy-$(date +%Y%m%d-%H%M%S).db"
  node -e '
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1]);
    db.exec("VACUUM INTO \x27" + process.argv[2].replace(/\x27/g, "\x27\x27") + "\x27");
    db.close();
  ' "$db" "$out" || die "database backup failed, nothing was changed"
  # keep the 10 newest pre-deploy snapshots
  ls -1t "$BACKUPS"/pre-deploy-*.db 2>/dev/null | tail -n +11 | xargs -r rm -f
  log "database snapshot: $out"
}

# Newest releases first.
list_releases() {
  ls -1dt "$RELEASES"/*/ 2>/dev/null | sed 's:/$::'
}

# A release counts toward KEEP_RELEASES only when it was built (BUILD_ID exists) and
# is not a *.failed leftover; husks of aborted builds never push a good one out.
is_good_release() {
  [[ "$1" != *.failed && -f "$1/apps/web/.next/BUILD_ID" ]]
}

# Pure selection (no deletion): release dirs that may be removed, one per line.
#  - the newest KEEP good releases stay, plus `current` and the good release right
#    below it; every other good release goes;
#  - a non-good dir goes once older than HUSK_MINUTES, except the newest *.failed
#    (kept for diagnosis).
releases_to_remove() {
  local keep="${KEEP_RELEASES}" husk="${HUSK_MINUTES:-10}" cur="${1:-}"
  local -a all=() good=()
  local d n=0 prev_cur="" newest_failed="" seen_cur=0
  declare -A protect=()
  while IFS= read -r d; do [[ -n "$d" ]] && all+=("$d"); done     < <(ls -1d "$RELEASES"/*/ 2>/dev/null | sed 's:/$::' | sort -r)
  for d in "${all[@]}"; do
    is_good_release "$d" && good+=("$d")
    [[ -z "$newest_failed" && "$d" == *.failed ]] && newest_failed="$d"
  done
  for d in "${good[@]}"; do
    ((n < keep)) && protect["$d"]=1
    n=$((n + 1))
    if ((seen_cur)) && [[ -z "$prev_cur" ]]; then prev_cur="$d"; fi
    [[ -n "$cur" && "$d" == "$cur" ]] && seen_cur=1
  done
  [[ -n "$cur" ]] && protect["$cur"]=1
  [[ -n "$prev_cur" ]] && protect["$prev_cur"]=1
  for d in "${all[@]}"; do
    [[ -n "${protect[$d]:-}" ]] && continue
    if is_good_release "$d"; then echo "$d"; continue; fi
    [[ "$d" == "$newest_failed" ]] && continue
    [[ -n "$(find "$d" -maxdepth 0 -mmin "+$husk" 2>/dev/null)" ]] && echo "$d"
  done
  return 0
}

prune_releases() {
  local cur dir
  cur="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  while IFS= read -r dir; do
    [[ -n "$dir" ]] || continue
    rm -rf "$dir"
    log "removed old release $(basename "$dir")"
  done < <(releases_to_remove "$cur")
}
