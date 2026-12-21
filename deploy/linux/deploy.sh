#!/usr/bin/env bash
# Redeploy loker-nx on a Linux server with pm2.
#
#   deploy/linux/deploy.sh            deploy origin/main
#   deploy/linux/deploy.sh <ref>      deploy a branch, tag or commit
#   FORCE=1 deploy/linux/deploy.sh    rebuild even when that commit is running
#   HEALTH_PATH=/x HEALTH_TIMEOUT=60  health check URL path (default /api/hmi/lockers) and seconds
#
# Steps: fetch, build a NEW release in its own folder (the running app is not
# touched), snapshot the database, move `current` to the new release, restart
# pm2, check health. If the check fails the previous release is restored.
# Docs: docs/deploy-pm2.md
#
# The body is one function so bash has read the whole script before anything
# runs: updating the repo cannot change the script that is currently executing.
set -euo pipefail

# Globals on purpose: the EXIT trap reads them after main() has returned.
release=""
switched=0

main() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # shellcheck source=lib.sh
  . "$here/lib.sh"

  check_tools
  [[ -d "$REPO/.git" ]] || die "no repository at $REPO. Run first-run.sh first."
  [[ -f "$SHARED/.env" ]] || die "missing $SHARED/.env. Run first-run.sh first."
  mkdir -p "$RELEASES" "$SHARED/data" "$LOKER_ROOT/logs"

  exec 9>"$LOKER_ROOT/.deploy.lock"
  flock -n 9 || die "another deploy or rollback is running"

  local ref="${1:-main}" sha short previous port
  log "fetching $LOKER_REPO_URL"
  git -C "$REPO" fetch --prune --tags origin

  # Keep these scripts current: if the clone can fast-forward and the scripts
  # changed, start over with the new ones (once, so it cannot loop).
  if [[ -z "${LOKER_REEXEC:-}" ]]; then
    local before after
    before="$(cat "$here"/deploy.sh "$here"/lib.sh | sha256sum)"
    git -C "$REPO" merge --ff-only origin/main >/dev/null 2>&1 || true
    after="$(cat "$here"/deploy.sh "$here"/lib.sh | sha256sum)"
    if [[ "$before" != "$after" ]]; then
      log "deploy scripts were updated, restarting with the new version"
      LOKER_REEXEC=1 exec bash "$here/deploy.sh" "$@"
    fi
  fi
  sha="$(git -C "$REPO" rev-parse --verify --quiet "origin/$ref^{commit}" ||
    git -C "$REPO" rev-parse --verify --quiet "$ref^{commit}")" ||
    die "unknown ref '$ref'"
  short="${sha:0:8}"

  previous="$(readlink -f "$CURRENT" 2>/dev/null || true)"
  if [[ -n "$previous" && "$(basename "$previous")" == *"-$short" && -z "${FORCE:-}" ]]; then
    log "commit $short is already running (FORCE=1 to rebuild)"
    return 0
  fi

  release="$RELEASES/$(date +%Y%m%d-%H%M%S)-$short"
  port="$(app_port)"
  log "deploying $ref ($short) as $(basename "$release")"

  cleanup_failed() {
    if ((switched == 0)) && [[ -d "$release" ]]; then
      rm -rf "$release"
      warn "build failed; the running release was not touched"
    fi
  }
  trap cleanup_failed EXIT

  mkdir -p "$release"
  git -C "$REPO" archive "$sha" | tar -x -C "$release"

  log "installing dependencies"
  (cd "$release" && pnpm install --frozen-lockfile --prefer-offline)
  log "building (this takes a minute)"
  (cd "$release" && pnpm nx run @loker/web:build)
  [[ -f "$release/apps/web/.next/BUILD_ID" ]] || die "build produced no .next/BUILD_ID"
  # The build cache (about 75 MB) is only for the next build; the app does not read it.
  rm -rf "$release/apps/web/.next/cache"

  # Linked only after the build: Turbopack cannot trace a symlink that points
  # outside the project, and shared/data holds the live database.
  ln -s "$SHARED/.env" "$release/apps/web/.env"
  ln -s "$SHARED/data" "$release/data"

  backup_db

  log "switching to the new release"
  switch_current "$release"
  switched=1
  pm2_apply

  if health_check "$port"; then
    log "healthy on port $port: $(basename "$release")"
    prune_releases
    pm2 status "$APP_NAME" || true
    return 0
  fi

  warn "health check failed, restoring the previous release"
  pm2 logs "$APP_NAME" --nostream --lines 30 2>/dev/null || true
  if [[ -n "$previous" && -d "$previous" ]]; then
    switch_current "$previous"
    pm2_apply
    if health_check "$port"; then
      log "previous release restored: $(basename "$previous")"
    else
      warn "the previous release is not healthy either, check: pm2 logs $APP_NAME"
    fi
  else
    warn "there was no previous release to go back to"
  fi
  mv "$release" "$release.failed" 2>/dev/null || true
  switched=0
  return 1
}

main "$@"
exit $?
