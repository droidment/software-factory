#!/usr/bin/env bash
set -euo pipefail

# Packages the repository and deploys it to the GCE VM via Docker Compose
# Usage: GCP_PROJECT_ID=my-project ./deploy/gcp/deploy.sh

PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [[ -z "$PROJECT_ID" ]]; then
  echo "Error: Set GCP_PROJECT_ID or run 'gcloud config set project <ID>' first."
  exit 1
fi

ZONE="${GCE_ZONE:-us-central1-a}"
VM_NAME="${VM_NAME:-software-factory-vm}"
DOMAIN="${DOMAIN:-factory.cleverpath.com}"
VERTEX_LOCATION="${VERTEX_LOCATION:-global}"
WEB_PORT="${WEB_PORT:-80}"
WEB_TLS_PORT="${WEB_TLS_PORT:-443}"

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ARCHIVE="/tmp/software-factory-bundle.tar.gz"

echo "==> Creating clean deployment tarball from ${ROOT_DIR}..."
tar -czf "${ARCHIVE}" \
  --exclude=".git" \
  --exclude="node_modules" \
  --exclude="platform/*/node_modules" \
  --exclude="platform/*/dist" \
  --exclude="data" \
  --exclude=".factory" \
  --exclude="factory/jobs" \
  -C "${ROOT_DIR}" .

echo "==> Copying bundle to ${VM_NAME} (${ZONE})..."
gcloud compute scp --project="${PROJECT_ID}" --zone="${ZONE}" "${ARCHIVE}" "${VM_NAME}:/tmp/software-factory-bundle.tar.gz"
rm -f "${ARCHIVE}"

EXTERNAL_IP=$(gcloud compute instances describe "${VM_NAME}" --project="${PROJECT_ID}" --zone="${ZONE}" --format='get(networkInterfaces[0].accessConfigs[0].natIP)')
SITE_ADDRESS="${DOMAIN:-:80}"
if [[ -n "${DOMAIN}" && -n "${EXTERNAL_IP}" ]]; then
  FALLBACK_SITE_ADDRESS="http://${EXTERNAL_IP}"
else
  FALLBACK_SITE_ADDRESS="http://localhost:80"
fi

echo "==> Extracting, configuring .env, and starting Docker Compose..."
gcloud compute ssh --project="${PROJECT_ID}" --zone="${ZONE}" "${VM_NAME}" --command="bash -s" <<EOF
set -euo pipefail
sudo mkdir -p /opt/software-factory
sudo tar -xzf /tmp/software-factory-bundle.tar.gz -C /opt/software-factory
rm -f /tmp/software-factory-bundle.tar.gz
cd /opt/software-factory
if [ ! -f .env ]; then
  cat > .env <<ENVFILE
GCP_PROJECT_ID=${PROJECT_ID}
VERTEX_LOCATION=${VERTEX_LOCATION}
GEMINI_MODEL_FAST=${GEMINI_MODEL_FAST:-gemini-4-hydrogen}
GEMINI_MODEL_PRO=${GEMINI_MODEL_PRO:-gemini-4-neon}
WEB_PORT=${WEB_PORT}
WEB_TLS_PORT=${WEB_TLS_PORT}
SITE_ADDRESS=${SITE_ADDRESS}
FALLBACK_SITE_ADDRESS=${FALLBACK_SITE_ADDRESS}
GITHUB_TOKEN=${GITHUB_TOKEN:-}
MAX_CONCURRENCY=${MAX_CONCURRENCY:-2}
ENVFILE
fi
sudo docker compose up -d --build
EOF

echo ""
echo "==> Deployed! Open the Software Factory Web UI at:"
if [[ -n "${DOMAIN}" ]]; then
  echo "    https://${DOMAIN}"
  echo "    http://${EXTERNAL_IP}:${WEB_PORT} (direct IP fallback)"
else
  echo "    http://${EXTERNAL_IP}:${WEB_PORT}"
fi
