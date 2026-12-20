#!/usr/bin/env bash
set -euo pipefail

# SubMix One-Command Installer for Ubuntu 24.04 LTS
# Usage: curl -sSL <raw-github-url>/install.sh | sudo bash

REPO_URL="${SUBMIX_REPO_URL:-https://github.com/yuzservice/mixpanel.git}"
INSTALL_DIR="/opt/submix"

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (use sudo)."
  exit 1
fi

echo "==> [1/5] Installing system prerequisites..."
apt-get update -qq
apt-get install -y -qq curl git openssl ca-certificates gnupg

if ! command -v docker &>/dev/null; then
  echo "==> Installing Docker & Docker Compose..."
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker
fi

# Auto-configure working Iran Docker registry mirrors if Docker Hub is blocked (403)
HUB_CODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 6 https://registry-1.docker.io/v2/library/alpine/manifests/latest || echo "000")
if [[ "$HUB_CODE" == "403" || "$HUB_CODE" == "000" ]] && ! grep -q "registry-mirrors" /etc/docker/daemon.json 2>/dev/null; then
  echo "==> Docker Hub blocked ($HUB_CODE); probing working Iran registry mirrors..."
  MIRRORS=()
  for m in "https://docker.arvancloud.ir" "https://mirror-docker.runflare.com" "https://focker.ir" "https://docker.iranserver.com" "https://registry.docker.ir"; do
    MCODE=$(curl -s -o /dev/null -w "%{http_code}" --max-time 4 "${m}/v2/" || echo "000")
    if [[ "$MCODE" == "200" || "$MCODE" == "401" ]]; then
      echo "    + Using mirror: $m"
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

echo "==> [2/5] Cloning / updating SubMix repository..."
if [[ -d "$INSTALL_DIR/.git" ]]; then
  git -C "$INSTALL_DIR" pull --ff-only
else
  git clone "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"

echo "==> [3/5] Configuring environment..."
if [[ ! -f .env ]]; then
  cp .env.example .env
  AES_KEY=$(openssl rand -hex 32)
  JWT_SEC=$(openssl rand -hex 32)
  DB_PASS=$(openssl rand -hex 16)
  sed -i "s|AES_ENCRYPTION_KEY=.*|AES_ENCRYPTION_KEY=${AES_KEY}|" .env
  sed -i "s|JWT_SECRET=.*|JWT_SECRET=${JWT_SEC}|" .env
  sed -i "s|POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${DB_PASS}|" .env
  sed -i "s|DATABASE_URL=.*|DATABASE_URL=postgres://submix:${DB_PASS}@postgres:5432/submix?sslmode=disable|" .env
  sed -i "s|ALLOW_PRIVATE_PANEL_URLS=.*|ALLOW_PRIVATE_PANEL_URLS=false|" .env
  echo "Generated fresh .env with secure random keys."
fi

echo "==> [4/5] Installing 'submix' CLI..."
chmod +x "$INSTALL_DIR/scripts/submix-cli.sh"
ln -sf "$INSTALL_DIR/scripts/submix-cli.sh" /usr/local/bin/submix

echo "==> [5/5] Building & starting SubMix (with Caddy Auto-SSL)..."
docker compose --profile prod up -d --build

echo ""
echo "============================================"
echo " SubMix installed successfully!"
echo " Dashboard: http://$(hostname -I | awk '{print $1}'):3000"
echo " API:       http://$(hostname -I | awk '{print $1}'):8080/api/health"
echo " CLI:       submix update | status | logs | backup | restart"
echo "============================================"
