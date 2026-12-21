#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="/opt/submix"
if [[ ! -d "$INSTALL_DIR" ]]; then
  INSTALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fi

cd "$INSTALL_DIR"

COMPOSE_ARGS=()
if [[ "$INSTALL_DIR" == "/opt/submix" ]] || docker ps -a --format '{{.Names}}' 2>/dev/null | grep -qE '^(mixpanel|submix)-caddy$'; then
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
    echo "==> MixPanel updated!"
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
    FILE="$INSTALL_DIR/backups/submix_$(date +%Y%m%d_%H%M%S).sql.gz"
    docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-submix}" "${POSTGRES_DB:-submix}" | gzip > "$FILE"
    echo "==> Backup saved to $FILE"
    ;;
  *)
    echo "MixPanel CLI"
    echo "Usage: mixpanel {update|status|logs [service]|restart|backup}"
    ;;
esac
