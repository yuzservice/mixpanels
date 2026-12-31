#!/usr/bin/env bash
set -euo pipefail

SERVER_USER="${DEPLOY_USER:-root}"
SERVER_HOST="${DEPLOY_HOST:-188.121.118.239}"
REMOTE_DIR="${DEPLOY_DIR:-/opt/mixpanels}"
SERVICES="${*:-backend frontend}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GO_BIN="${GO_BIN:-$(command -v go || echo /opt/homebrew/bin/go)}"
CTL_SOCK="/tmp/mixpanels_deploy_ssh_${SERVER_HOST}.sock"
SSH_OPTS="-o StrictHostKeyChecking=no -o ServerAliveInterval=15 -o ControlMaster=auto -o ControlPath=${CTL_SOCK} -o ControlPersist=180"

BUILD_BACKEND=0
BUILD_FRONTEND=0
for svc in ${SERVICES}; do
  [[ "$svc" == "backend" ]] && BUILD_BACKEND=1
  [[ "$svc" == "frontend" ]] && BUILD_FRONTEND=1
done

cleanup() {
  ssh -O exit -o ControlPath="${CTL_SOCK}" "${SERVER_USER}@${SERVER_HOST}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo ">>> [1/4] Connecting to ${SERVER_USER}@${SERVER_HOST}..."
ssh ${SSH_OPTS} -fN "${SERVER_USER}@${SERVER_HOST}"
REMOTE_ARCH="$(ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" "uname -m")"
if [[ "${REMOTE_ARCH}" == "aarch64" || "${REMOTE_ARCH}" == "arm64" ]]; then
  GO_ARCH="arm64"
else
  GO_ARCH="amd64"
fi
echo "    Server architecture: ${REMOTE_ARCH} (GOARCH=${GO_ARCH})"

echo ">>> [2/4] Building locally on laptop (server needs ZERO external internet)..."
if [[ "${BUILD_BACKEND}" == "1" ]]; then
  echo "    Building Go backend binary (linux/${GO_ARCH})..."
  (cd "${SCRIPT_DIR}/backend" && GOPROXY=off CGO_ENABLED=0 GOOS=linux GOARCH="${GO_ARCH}" "${GO_BIN}" build -ldflags="-s -w" -o mixpanels-server ./cmd/server || (CGO_ENABLED=0 GOOS=linux GOARCH="${GO_ARCH}" "${GO_BIN}" build -ldflags="-s -w" -o mixpanels-server ./cmd/server))
fi
if [[ "${BUILD_FRONTEND}" == "1" ]]; then
  echo "    Building frontend dist..."
  (cd "${SCRIPT_DIR}/frontend" && npm run build)
fi

echo ">>> [3/4] Uploading prebuilt artifacts directly to ${REMOTE_DIR}..."
ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" "mkdir -p ${REMOTE_DIR}/.prebuilt-backend ${REMOTE_DIR}/.prebuilt-frontend/dist"

if [[ "${BUILD_BACKEND}" == "1" ]]; then
  rsync -az -e "ssh ${SSH_OPTS}" \
    "${SCRIPT_DIR}/backend/mixpanels-server" \
    "${SCRIPT_DIR}/backend/Dockerfile.prebuilt" \
    "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/.prebuilt-backend/"
fi
if [[ "${BUILD_FRONTEND}" == "1" ]]; then
  rsync -az --delete -e "ssh ${SSH_OPTS}" \
    "${SCRIPT_DIR}/frontend/dist/" \
    "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/.prebuilt-frontend/dist/"
  rsync -az -e "ssh ${SSH_OPTS}" \
    "${SCRIPT_DIR}/frontend/nginx.conf" \
    "${SCRIPT_DIR}/frontend/Dockerfile.prebuilt" \
    "${SERVER_USER}@${SERVER_HOST}:${REMOTE_DIR}/.prebuilt-frontend/"
fi

echo ">>> [4/4] Packaging offline Docker images & restarting (${SERVICES}) on server..."
REMOTE_CMD="set -euo pipefail; cd ${REMOTE_DIR};"
if [[ "${BUILD_BACKEND}" == "1" ]]; then
  REMOTE_CMD+=" docker image inspect mixpanels-backend-base:latest >/dev/null 2>&1 || docker tag mixpanels-backend:latest mixpanels-backend-base:latest;"
  REMOTE_CMD+=" DOCKER_BUILDKIT=0 docker build --pull=false -f .prebuilt-backend/Dockerfile.prebuilt -t mixpanels-backend:latest .prebuilt-backend;"
fi
if [[ "${BUILD_FRONTEND}" == "1" ]]; then
  REMOTE_CMD+=" docker image inspect mixpanels-frontend-base:latest >/dev/null 2>&1 || docker tag mixpanels-frontend:latest mixpanels-frontend-base:latest;"
  REMOTE_CMD+=" DOCKER_BUILDKIT=0 docker build --pull=false -f .prebuilt-frontend/Dockerfile.prebuilt -t mixpanels-frontend:latest .prebuilt-frontend;"
fi
REMOTE_CMD+=" docker compose up -d --no-build --force-recreate ${SERVICES}; docker compose ps; docker logs mixpanels-backend --tail 15"

ssh ${SSH_OPTS} "${SERVER_USER}@${SERVER_HOST}" "${REMOTE_CMD}"

echo ">>> Offline deploy completed successfully!"
