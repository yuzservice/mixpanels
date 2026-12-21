#!/usr/bin/env bash
set -euo pipefail

# MixPanels One-Command Installer for Ubuntu 24.04 LTS
# Usage: curl -sSL https://raw.githubusercontent.com/yuzservice/mixpanels/main/install.sh | sudo bash

REPO_URL="${MIXPANELS_REPO_URL:-https://github.com/yuzservice/mixpanels.git}"
INSTALL_DIR="/opt/mixpanels"

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (use sudo)."
  exit 1
fi

echo "==> [1/5] Checking system prerequisites..."
if ! command -v curl &>/dev/null || ! command -v git &>/dev/null || ! command -v openssl &>/dev/null; then
  apt-get update -qq || true
  apt-get install -y -qq curl git openssl ca-certificates gnupg
fi

if ! command -v docker &>/dev/null; then
  echo "==> Installing Docker & Docker Compose..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

# Ensure Docker can pull from Docker Hub; if blocked (403 in Iran), configure working Iran mirrors
if ! docker pull -q alpine:3.21 >/dev/null 2>&1; then
  echo "==> Direct Docker Hub pull failed (403/blocked); probing working Iran registry mirrors..."
  MIRRORS=()
  for m in "https://docker.arvancloud.ir" "https://mirror-docker.runflare.com" "https://focker.ir" "https://docker.iranserver.com" "https://registry.docker.ir" "https://hub.hamdocker.ir"; do
    MCODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "${m}/v2/" || echo "000")
    if [[ "$MCODE" == "200" || "$MCODE" == "401" ]]; then
      echo "    + Working mirror: $m"
      MIRRORS+=("\"$m\"")
    fi
  done
  if [[ ${#MIRRORS[@]} -eq 0 ]]; then
    MIRRORS=("\"https://docker.arvancloud.ir\"" "\"https://mirror-docker.runflare.com\"" "\"https://focker.ir\"")
  fi
  MIRROR_JSON=$(IFS=,; echo "${MIRRORS[*]}")
  mkdir -p /etc/docker
  [[ -f /etc/docker/daemon.json ]] && cp /etc/docker/daemon.json "/etc/docker/daemon.json.bak.$(date +%s)"
  cat > /etc/docker/daemon.json <<EOF
{
  "registry-mirrors": [${MIRROR_JSON}]
}
EOF
  systemctl restart docker
  sleep 2
fi

# Migrate legacy /opt/submix or /opt/mixpanel directory and Docker volume if upgrading
for OLD_DIR in /opt/submix /opt/mixpanel; do
  if [[ -d "$OLD_DIR" && ! -d "$INSTALL_DIR" ]]; then
    echo "==> Migrating $OLD_DIR to $INSTALL_DIR..."
    docker compose -f "$OLD_DIR/docker-compose.yml" --profile prod down >/dev/null 2>&1 || true
    mv "$OLD_DIR" "$INSTALL_DIR"
    git -C "$INSTALL_DIR" remote set-url origin "$REPO_URL" >/dev/null 2>&1 || true
    OLD_VOL="$(basename "$OLD_DIR")_postgres_data"
    if docker volume inspect "$OLD_VOL" >/dev/null 2>&1 && ! docker volume inspect mixpanels_postgres_data >/dev/null 2>&1; then
      docker volume create mixpanels_postgres_data >/dev/null
      docker run --rm -v "${OLD_VOL}:/from" -v mixpanels_postgres_data:/to alpine:3.21 sh -c "cp -a /from/. /to/"
    fi
    break
  fi
done

echo "==> [2/5] Cloning / updating MixPanels repository..."
if [[ -d "$INSTALL_DIR/.git" ]]; then
  git -C "$INSTALL_DIR" remote set-url origin "$REPO_URL"
  git -C "$INSTALL_DIR" config core.fileMode false
  git -C "$INSTALL_DIR" fetch origin main
  git -C "$INSTALL_DIR" reset --hard origin/main
else
  git clone "$REPO_URL" "$INSTALL_DIR"
  git -C "$INSTALL_DIR" config core.fileMode false
fi

cd "$INSTALL_DIR"

echo "==> [3/5] Configuring environment..."
if [[ ! -f .env ]]; then
  cp .env.example .env
  AES_KEY=$(openssl rand -hex 32)
  JWT_SEC=$(openssl rand -hex 32)
  DB_PASS=$(openssl rand -hex 16)
  SERVER_IP=$(hostname -I | awk '{print $1}')
  sed -i "s|PUBLIC_BASE_URL=.*|PUBLIC_BASE_URL=http://${SERVER_IP}:8080|" .env
  sed -i "s|AES_ENCRYPTION_KEY=.*|AES_ENCRYPTION_KEY=${AES_KEY}|" .env
  sed -i "s|JWT_SECRET=.*|JWT_SECRET=${JWT_SEC}|" .env
  sed -i "s|POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${DB_PASS}|" .env
  sed -i "s|DATABASE_URL=.*|DATABASE_URL=postgres://mixpanels:${DB_PASS}@postgres:5432/mixpanels?sslmode=disable|" .env
  sed -i "s|ALLOW_PRIVATE_PANEL_URLS=.*|ALLOW_PRIVATE_PANEL_URLS=false|" .env
  echo "Generated fresh .env with secure random keys."
fi

echo "==> [4/5] Installing 'mixpanels' CLI..."
chmod +x "$INSTALL_DIR/scripts/mixpanels-cli.sh"
ln -sf "$INSTALL_DIR/scripts/mixpanels-cli.sh" /usr/local/bin/mixpanels
ln -sf "$INSTALL_DIR/scripts/mixpanels-cli.sh" /usr/bin/mixpanels
rm -f /usr/local/bin/submix /usr/local/bin/mixpanel /usr/bin/submix /usr/bin/mixpanel

echo "==> [5/5] Building & starting MixPanels (with Caddy Auto-SSL)..."
docker compose --profile prod up -d --build

echo ""
echo "============================================"
echo " MixPanels installed successfully!"
echo " Dashboard: http://$(hostname -I | awk '{print $1}'):3000"
echo " API:       http://$(hostname -I | awk '{print $1}'):8080/api/health"
echo " CLI:       mixpanels update | status | logs | backup | restart"
echo "============================================"
