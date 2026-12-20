#!/usr/bin/env bash
# Go back to an earlier release (instant: no build, only a symlink and a restart).
#
#   deploy/linux/rollback.sh                    previous release
#   deploy/linux/rollback.sh <release-or-sha>   a specific release (see --list)
#   deploy/linux/rollback.sh --list             show releases and database snapshots
#   deploy/linux/rollback.sh --restore-db [FILE] --yes
#                                               ALSO put back a database snapshot
#                                               (default: the newest pre-deploy one).
#                                               Everything written after that snapshot is lost.
#
# Releases are code only. Migrations only add things, so older code normally
# runs on a newer database; restore a snapshot only if it does not.
# Docs: docs/deploy-pm2.md
set -euo pipefail

main() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # shellcheck source=lib.sh
  . "$here/lib.sh"

  check_tools
  [[ -d "$RELEASES" ]] || die "no releases at $RELEASES"

  local target="" restore=0 snapshot="" yes=0 list=0
  while (($#)); do
    case "$1" in
      --list) list=1 ;;
      --restore-db)
        restore=1
        if [[ "${2:-}" != "" && "${2:-}" != --* ]]; then snapshot="$2"; shift; fi
        ;;
      --yes) yes=1 ;;
      -*) die "unknown option $1" ;;
      *) target="$1" ;;
    esac
    shift
  done

  local current
  current="$(readlink -f "$CURRENT" 2>/dev/null || true)"

  if ((list)); then
    echo "Releases (newest first, * = running):"
    list_releases | while read -r dir; do
      printf '  %s %s\n' "$([[ "$(readlink -f "$dir")" == "$current" ]] && echo '*' || echo ' ')" "$(basename "$dir")"
    done
    echo "Database snapshots:"
    ls -1t "$BACKUPS"/*.db 2>/dev/null | head -n 10 | sed 's/^/    /' || true
    return 0
  fi

  exec 9>"$LOKER_ROOT/.deploy.lock"
  flock -n 9 || die "another deploy or rollback is running"

  local dest=""
  if [[ -n "$target" ]]; then
    dest="$(list_releases | grep -F "$target" | head -n 1 || true)"
    [[ -n "$dest" ]] || die "no release matches '$target' (try --list)"
  else
    # the newest release that is not the running one and not a failed build
    dest="$(list_releases | grep -v '\.failed$' | while read -r dir; do
      [[ "$(readlink -f "$dir")" == "$current" ]] || { echo "$dir"; break; }
    done)"
    [[ -n "$dest" ]] || die "there is no earlier release to go back to"
  fi
  [[ "$(readlink -f "$dest")" != "$current" ]] || die "that release is already running"
  [[ -f "$dest/apps/web/.next/BUILD_ID" ]] || die "$(basename "$dest") has no build"

  local port
  port="$(app_port)"

  if ((restore)); then
    ((yes)) || die "--restore-db replaces the live database; add --yes to confirm"
    [[ -n "$snapshot" ]] || snapshot="$(ls -1t "$BACKUPS"/pre-deploy-*.db 2>/dev/null | head -n 1 || true)"
    [[ -f "$snapshot" ]] || die "no database snapshot found"
    log "stopping $APP_NAME and restoring $(basename "$snapshot")"
    pm2 stop "$APP_NAME" >/dev/null 2>&1 || true
    cp -f "$SHARED/data/loker.db" "$BACKUPS/before-restore-$(date +%Y%m%d-%H%M%S).db" 2>/dev/null || true
    rm -f "$SHARED/data/loker.db-wal" "$SHARED/data/loker.db-shm"
    cp -f "$snapshot" "$SHARED/data/loker.db"
  fi

  log "switching to $(basename "$dest")"
  switch_current "$dest"
  pm2_apply
  if health_check "$port"; then
    log "healthy on port $port: $(basename "$dest")"
    pm2 status "$APP_NAME" || true
  else
    pm2 logs "$APP_NAME" --nostream --lines 30 2>/dev/null || true
    die "the release did not become healthy; check: pm2 logs $APP_NAME"
  fi
}

main "$@"
exit $?
