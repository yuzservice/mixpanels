#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="/opt/mixpanels"
if [[ ! -d "$INSTALL_DIR" ]]; then
  INSTALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fi

cd "$INSTALL_DIR"

if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi

COMPOSE_ARGS=()
if [[ "$INSTALL_DIR" == "/opt/mixpanels" ]] || docker ps -a --format '{{.Names}}' 2>/dev/null | grep -q '^mixpanels-caddy$'; then
  COMPOSE_ARGS=(--profile prod)
fi

case "${1:-help}" in
  update)
    echo "==> Pulling latest changes from GitHub..."
    git config core.fileMode false
    OLD_HEAD=$(git rev-parse HEAD 2>/dev/null || echo "")
    git fetch origin main
    git reset --hard origin/main
    NEW_HEAD=$(git rev-parse HEAD 2>/dev/null || echo "")

    chmod +x "$INSTALL_DIR/scripts/mixpanels-cli.sh"
    ln -sf "$INSTALL_DIR/scripts/mixpanels-cli.sh" /usr/local/bin/mixpanels
    ln -sf "$INSTALL_DIR/scripts/mixpanels-cli.sh" /usr/bin/mixpanels

    CHANGED=""
    if [[ -n "$OLD_HEAD" && "$OLD_HEAD" != "$NEW_HEAD" ]]; then
      CHANGED=$(git diff --name-only "$OLD_HEAD" "$NEW_HEAD" || true)
    fi

    SERVICES=()
    if [[ -n "${2:-}" ]]; then
      SERVICES=("${@:2}")
    else
      if [[ -z "$OLD_HEAD" ]] || echo "$CHANGED" | grep -qE '^backend/'; then
        SERVICES+=(backend)
      fi
      if [[ -z "$OLD_HEAD" ]] || echo "$CHANGED" | grep -qE '^frontend/'; then
        SERVICES+=(frontend)
      fi
    fi

    export DOCKER_BUILDKIT=1
    export COMPOSE_DOCKER_CLI_BUILD=1
    if [[ ${#SERVICES[@]} -gt 0 ]]; then
      echo "==> Incrementally rebuilding changed services: ${SERVICES[*]}..."
      docker compose "${COMPOSE_ARGS[@]}" build "${SERVICES[@]}"
      docker compose "${COMPOSE_ARGS[@]}" up -d --no-deps "${SERVICES[@]}"
    elif echo "$CHANGED" | grep -qE '^(docker-compose\.yml|Caddyfile|\.env)'; then
      echo "==> Compose/Caddy config changed; syncing containers..."
      docker compose "${COMPOSE_ARGS[@]}" up -d --remove-orphans
    else
      echo "==> No backend/frontend/config changes detected; skipping Docker rebuild."
    fi
    echo "==> MixPanels updated!"
    ;;
  status)
    docker compose "${COMPOSE_ARGS[@]}" ps
    ;;
  logs)
    docker compose "${COMPOSE_ARGS[@]}" logs -f --tail=100 "${2:-backend}"
    ;;
  restart)
    docker compose "${COMPOSE_ARGS[@]}" restart
    ;;
  backup)
    mkdir -p "$INSTALL_DIR/backups"
    FILE="$INSTALL_DIR/backups/mixpanels_$(date +%Y%m%d_%H%M%S).sql.gz"
    docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-mixpanels}" "${POSTGRES_DB:-mixpanels}" | gzip > "$FILE"
    echo "==> Backup saved to $FILE"
    ;;
  *)
    echo "MixPanels CLI"
    echo "Usage: mixpanels {update|status|logs [service]|restart|backup}"
    ;;
esac
