#!/usr/bin/env bash
set -euo pipefail

SERVER_USER="${DEPLOY_USER:-root}"
SERVER_HOST="${DEPLOY_HOST:-188.121.118.239}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/mixpanels}"
SERVICES="${*:-backend frontend}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CTL_SOCK="/tmp/mixpanels_deploy_ssh_${SERVER_HOST}.sock"
SSH_OPTS="-o StrictHostKeyChecking=no -o ServerAliveInterval=15 -o ControlMaster=auto -o ControlPath=${CTL_SOCK} -o ControlPersist=120"

cleanup() {
  ssh -O exit -o ControlPath="${CTL_SOCK}" "${SERVER_USER}@${SERVER_HOST}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo ">>> [1/3] Connecting to ${SERVER_USER}@${SERVER_HOST}..."
ssh ${SSH_OPTS} -fN "${SERVER_USER}@${SERVER_HOST}"

echo ">>> [2/3] Syncing backend & frontend from laptop to ${REMOTE_DIR} (no GitHub needed)..."
rsync -az --delete \
  -e "ssh ${SSH_OPTS}" \
  --exclude '.DS_Store' \
  "${SCRIPT_DIR}/backend/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/backend/"

rsync -az --delete \
  -e "ssh ${SSH_OPTS}" \
  --exclude 'node_modules' \
  --exclude 'dist' \
  --exclude '.DS_Store' \
  "${SCRIPT_DIR}/frontend/" "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/frontend/"

rsync -az \
  -e "ssh ${SSH_OPTS}" \
  "${SCRIPT_DIR}/docker-compose.yml" \
  "${SCRIPT_DIR}/Caddyfile" \
  "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/"

echo ">>> [3/3] Building and restarting services (${SERVICES}) on server..."
ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" "cd ${REMOTE_DIR} && DOCKER_BUILDKIT=1 docker compose up -d --build ${SERVICES} && docker compose ps && docker logs mixpanels-backend --tail 15"

echo ">>> Deploy completed successfully."
