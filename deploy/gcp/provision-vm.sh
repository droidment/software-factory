#!/usr/bin/env bash
set -euo pipefail

# Provisions a single GCE VM with Vertex AI IAM permissions and Docker Compose ready
# Usage: GCP_PROJECT_ID=my-project ./deploy/gcp/provision-vm.sh

PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [[ -z "$PROJECT_ID" ]]; then
  echo "Error: Set GCP_PROJECT_ID or run 'gcloud config set project <ID>' first."
  exit 1
fi

ZONE="${GCE_ZONE:-us-central1-a}"
VM_NAME="${VM_NAME:-software-factory-vm}"
MACHINE_TYPE="${MACHINE_TYPE:-e2-standard-8}"
DISK_SIZE="${DISK_SIZE:-100GB}"
SA_NAME="factory-vm-sa"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo "==> Using project: ${PROJECT_ID} (zone: ${ZONE})"
gcloud config set project "${PROJECT_ID}"

echo "==> Enabling Compute Engine & Vertex AI APIs..."
gcloud services enable compute.googleapis.com aiplatform.googleapis.com

echo "==> Creating service account ${SA_EMAIL} (if not exists)..."
if ! gcloud iam service-accounts describe "${SA_EMAIL}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${SA_NAME}" \
    --display-name="Software Factory GCE Runtime"
fi

echo "==> Granting roles/aiplatform.user to ${SA_EMAIL}..."
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/aiplatform.user" >/dev/null

echo "==> Creating firewall rule allow-factory-web (ports 80, 443, 8080)..."
if ! gcloud compute firewall-rules describe allow-factory-web >/dev/null 2>&1; then
  gcloud compute firewall-rules create allow-factory-web \
    --allow=tcp:80,tcp:443,tcp:8080 \
    --target-tags=software-factory \
    --description="Allow HTTP/HTTPS traffic to Software Factory Web UI"
fi

STARTUP_SCRIPT=$(cat <<'EOF'
#!/usr/bin/env bash
set -e
if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
mkdir -p /opt/software-factory
chmod 777 /opt/software-factory
EOF
)

echo "==> Creating GCE VM ${VM_NAME} (${MACHINE_TYPE}, ${DISK_SIZE} pd-ssd)..."
gcloud compute instances create "${VM_NAME}" \
  --zone="${ZONE}" \
  --machine-type="${MACHINE_TYPE}" \
  --boot-disk-size="${DISK_SIZE}" \
  --boot-disk-type=pd-ssd \
  --image-family=ubuntu-2404-lts-amd64 \
  --image-project=ubuntu-os-cloud \
  --service-account="${SA_EMAIL}" \
  --scopes=https://www.googleapis.com/auth/cloud-platform \
  --tags=software-factory \
  --metadata=startup-script="${STARTUP_SCRIPT}"

EXTERNAL_IP=$(gcloud compute instances describe "${VM_NAME}" --zone="${ZONE}" --format='get(networkInterfaces[0].accessConfigs[0].natIP)')
echo ""
echo "==> VM provisioned! External IP: ${EXTERNAL_IP}"
echo "    Wait ~60s for Docker installation to complete, then run:"
echo "    GCP_PROJECT_ID=${PROJECT_ID} ./deploy/gcp/deploy.sh"
