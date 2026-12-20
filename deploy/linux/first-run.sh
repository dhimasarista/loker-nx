#!/usr/bin/env bash
# First installation of loker-nx on a Linux server with pm2, on port 3000.
#
#   ADMIN_EMAIL=admin@example.com PUBLIC_BASE_URL=https://lock.example.com \
#     deploy/linux/first-run.sh
#
# Optional variables: LOKER_ROOT (default ~/loker-app), PORT (3000), HOSTNAME_BIND
# (address to listen on, default 0.0.0.0; use 127.0.0.1 behind nginx or a
# tunnel), TRUST_PROXY (true behind nginx/Cloudflare on this machine),
# ADMIN_NAME, DRIVER (simulated), LOKER_REPO_URL.
# It creates the folders, a shared/.env with a random admin password (printed
# once), clones the repository, runs the first deploy and saves the pm2 list.
# Docs: docs/deploy-pm2.md
set -euo pipefail

main() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # shellcheck source=lib.sh
  . "$here/lib.sh"

  check_tools
  mkdir -p "$RELEASES" "$SHARED/data" "$LOKER_ROOT/logs"

  if [[ ! -d "$REPO/.git" ]]; then
    log "cloning $LOKER_REPO_URL"
    git clone "$LOKER_REPO_URL" "$REPO"
  else
    log "repository already at $REPO"
  fi

  if [[ -f "$SHARED/.env" ]]; then
    log "keeping the existing $SHARED/.env"
  else
    need openssl "Install openssl."
    local email="${ADMIN_EMAIL:-admin@loker.local}" name="${ADMIN_NAME:-Admin}"
    local password port="${PORT:-3000}"
    password="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"
    {
      echo "# loker-nx settings, written by first-run.sh on $(date -u +%Y-%m-%dT%H:%MZ)"
      echo "ADMIN_EMAIL=$email"
      echo "ADMIN_PASSWORD=$password"
      echo "ADMIN_NAME=$name"
      echo "PORT=$port"
      echo "DRIVER=${DRIVER:-simulated}"
      echo "SEED_LOCKERS=6"
      [[ -n "${HOSTNAME_BIND:-}" ]] && echo "HOSTNAME=$HOSTNAME_BIND"
      [[ -n "${PUBLIC_BASE_URL:-}" ]] && echo "PUBLIC_BASE_URL=$PUBLIC_BASE_URL"
      [[ -n "${TRUST_PROXY:-}" ]] && echo "TRUST_PROXY=$TRUST_PROXY"
    } >"$SHARED/.env"
    chmod 600 "$SHARED/.env"
    echo
    echo "  Admin login (shown only once, change it in the Akun page):"
    echo "    email:    $email"
    echo "    password: $password"
    echo
  fi

  "$here/deploy.sh" "${DEPLOY_REF:-main}"

  pm2 save >/dev/null 2>&1 || true
  log "app is running under pm2 as '$APP_NAME' on port $(app_port)"
  echo
  echo "  To start it again after a reboot, run ONCE the command that this prints:"
  echo "    pm2 startup"
  echo "  (it shows a 'sudo env PATH=... pm2 startup ...' line; copy and run that line, then: pm2 save)"
  echo
  echo "  Later updates:  $REPO/deploy/linux/deploy.sh"
  echo "  Rollback:       $REPO/deploy/linux/rollback.sh"
}

main "$@"
exit $?
