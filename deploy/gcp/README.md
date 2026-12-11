# Hosting on Google Cloud (Single GCE VM + Docker Compose + Vertex AI)

This setup runs the **Software Factory Web UI**, **Control Plane API**, and **Full Rust + WASM + Native Toolchain** on a single GCE VM with persistent SSD volumes for Cargo registry, `sccache`, and job workspaces, authenticating to **Vertex AI Gemini** via the VM's attached IAM service account.

## 1. Prerequisites
- A GCP Project with Billing enabled (configured for `sffactorygpt`).
- [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) authenticated (`gcloud auth login`).

## 2. Provision the GCE VM & Vertex AI IAM

### Windows (PowerShell)
```powershell
.\deploy\gcp\provision-vm.ps1 -ProjectId sffactorygpt -Zone us-central1-a
```
*(Pass `-MachineType e2-standard-4` if you want a smaller/lower-cost VM than the `e2-standard-8` default.)*

### macOS / Linux (Bash)
```bash
export GCP_PROJECT_ID="sffactorygpt"
export GCE_ZONE="us-central1-a"
chmod +x deploy/gcp/*.sh
./deploy/gcp/provision-vm.sh
```

This creates:
- Service account `factory-vm-sa` with `roles/aiplatform.user`
- Firewall rule `allow-factory-web` (TCP 80, 443, 8080)
- Ubuntu 24.04 VM (`100GB` PD-SSD) with Docker + Docker Compose installed

## 3. Deploy the Factory Stack

### Windows (PowerShell)
```powershell
.\deploy\gcp\deploy.ps1 -ProjectId sffactorygpt -Zone us-central1-a
```

### macOS / Linux (Bash)
```bash
export GCP_PROJECT_ID="sffactorygpt"
export VERTEX_LOCATION="us-central1"
./deploy/gcp/deploy.sh
```

Once built, open `http://<EXTERNAL_IP>` in your browser.

## 4. Local Docker Compose Testing
Root `.env` is pre-configured for `GCP_PROJECT_ID=sffactorygpt` and `VERTEX_LOCATION=us-central1`:
```powershell
docker compose up --build
```
Then visit `http://localhost:8080`.
