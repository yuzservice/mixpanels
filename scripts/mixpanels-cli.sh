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
    git fetch origin main
    git reset --hard origin/main
    echo "==> Rebuilding and restarting containers..."
    docker compose "${COMPOSE_ARGS[@]}" up -d --build --remove-orphans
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
