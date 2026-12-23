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
    BACKUP_DIR="$INSTALL_DIR/backups"
    mkdir -p "$BACKUP_DIR"
    STAMP="$(date +%Y%m%d_%H%M%S)"
    STAGE="$(mktemp -d)"
    trap 'rm -rf "$STAGE"' EXIT

    echo "==> [1/4] Dumping PostgreSQL database..."
    docker compose "${COMPOSE_ARGS[@]}" exec -T postgres pg_dump --clean --if-exists -U "${POSTGRES_USER:-mixpanels}" "${POSTGRES_DB:-mixpanels}" | gzip > "$STAGE/database.sql.gz"

    echo "==> [2/4] Saving Redis snapshot (if available)..."
    if docker compose "${COMPOSE_ARGS[@]}" exec -T redis redis-cli BGSAVE >/dev/null 2>&1; then
      sleep 1
      docker cp mixpanels-redis:/data/dump.rdb "$STAGE/redis_dump.rdb" 2>/dev/null || true
    fi

    echo "==> [3/4] Collecting .env, Caddyfile, and compose config..."
    [[ -f "$INSTALL_DIR/.env" ]] && cp "$INSTALL_DIR/.env" "$STAGE/.env"
    [[ -f "$INSTALL_DIR/Caddyfile" ]] && cp "$INSTALL_DIR/Caddyfile" "$STAGE/Caddyfile"
    [[ -f "$INSTALL_DIR/docker-compose.yml" ]] && cp "$INSTALL_DIR/docker-compose.yml" "$STAGE/docker-compose.yml"

    CADDY_VOL=$(docker volume ls --format '{{.Name}}' | grep -E '(^|_)caddy_data$' | head -n1 || true)
    if [[ -n "$CADDY_VOL" ]]; then
      echo "==> [3b/4] Archiving Caddy TLS volume ($CADDY_VOL)..."
      docker run --rm -v "${CADDY_VOL}:/source:ro" -v "$STAGE:/backup" alpine:3.21 tar -czf /backup/caddy_data.tar.gz -C /source . 2>/dev/null || true
    fi

    GIT_REV=$(git rev-parse --short HEAD 2>/dev/null || echo "unknown")
    cat > "$STAGE/manifest.json" <<EOF
{
  "created_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "hostname": "$(hostname)",
  "git_commit": "$GIT_REV",
  "postgres_db": "${POSTGRES_DB:-mixpanels}"
}
EOF

    ARCHIVE="$BACKUP_DIR/mixpanels_full_${STAMP}.tar.gz"
    echo "==> [4/4] Packing archive: $ARCHIVE"
    tar -czf "$ARCHIVE" -C "$STAGE" .
    chmod 600 "$ARCHIVE"

    KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"
    ls -1t "$BACKUP_DIR"/mixpanels_full_*.tar.gz 2>/dev/null | tail -n +$((KEEP_COUNT + 1)) | xargs -r rm -f

    SIZE_H=$(du -h "$ARCHIVE" | cut -f1)
    echo "==> Full infrastructure backup completed: $ARCHIVE ($SIZE_H)"
    ;;
  restore)
    ARCHIVE="${2:-}"
    if [[ -z "$ARCHIVE" || ! -f "$ARCHIVE" ]]; then
      echo "Usage: mixpanels restore /opt/mixpanels/backups/mixpanels_full_YYYYMMDD_HHMMSS.tar.gz"
      exit 1
    fi
    STAGE="$(mktemp -d)"
    trap 'rm -rf "$STAGE"' EXIT
    echo "==> Extracting $ARCHIVE..."
    tar -xzf "$ARCHIVE" -C "$STAGE"

    if [[ ! -f "$STAGE/database.sql.gz" ]]; then
      echo "ERROR: Invalid backup archive (missing database.sql.gz)"
      exit 1
    fi

    if [[ -f "$STAGE/.env" ]]; then
      [[ -f "$INSTALL_DIR/.env" ]] && cp "$INSTALL_DIR/.env" "$INSTALL_DIR/.env.pre_restore.$(date +%s)"
      cp "$STAGE/.env" "$INSTALL_DIR/.env"
      set -a
      source "$INSTALL_DIR/.env"
      set +a
      echo "==> Restored .env (encryption keys & environment)"
    fi

    if [[ -f "$STAGE/Caddyfile" ]]; then
      cp "$STAGE/Caddyfile" "$INSTALL_DIR/Caddyfile"
      echo "==> Restored Caddyfile"
    fi

    echo "==> Ensuring postgres is running..."
    docker compose "${COMPOSE_ARGS[@]}" up -d postgres
    sleep 3

    echo "==> Restoring PostgreSQL database..."
    gunzip -c "$STAGE/database.sql.gz" | docker compose "${COMPOSE_ARGS[@]}" exec -T postgres psql -U "${POSTGRES_USER:-mixpanels}" -d "${POSTGRES_DB:-mixpanels}" >/dev/null

    if [[ -f "$STAGE/caddy_data.tar.gz" ]]; then
      CADDY_VOL=$(docker volume ls --format '{{.Name}}' | grep -E '(^|_)caddy_data$' | head -n1 || true)
      if [[ -n "$CADDY_VOL" ]]; then
        echo "==> Restoring Caddy TLS volume ($CADDY_VOL)..."
        docker run --rm -v "${CADDY_VOL}:/target" -v "$STAGE:/backup:ro" alpine:3.21 sh -c "rm -rf /target/* && tar -xzf /backup/caddy_data.tar.gz -C /target" 2>/dev/null || true
      fi
    fi

    echo "==> Restarting MixPanels services..."
    docker compose "${COMPOSE_ARGS[@]}" up -d --remove-orphans
    echo "==> Restore completed successfully!"
    ;;
  backup-cron)
    HOURS="${2:-6}"
    CRON_FILE="/etc/cron.d/mixpanels-backup"
    if [[ "$HOURS" == "off" || "$HOURS" == "disable" ]]; then
      rm -f "$CRON_FILE"
      echo "==> Automatic CLI infrastructure backup cron disabled."
    else
      cat > "$CRON_FILE" <<EOF
0 */${HOURS} * * * root /usr/local/bin/mixpanels backup >> /var/log/mixpanels-backup.log 2>&1
EOF
      chmod 644 "$CRON_FILE"
      echo "==> Automatic CLI infrastructure backup scheduled every ${HOURS} hour(s) via $CRON_FILE"
    fi
    ;;
  *)
    echo "MixPanels CLI"
    echo "Usage: mixpanels {update|status|logs [service]|restart|backup|restore <archive>|backup-cron [hours|off]}"
    ;;
esac
