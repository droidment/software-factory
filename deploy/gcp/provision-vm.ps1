param(
    [string]$ProjectId = "sffactorygpt",
    [string]$Zone = "us-central1-a",
    [string]$VmName = "software-factory-vm",
    [string]$MachineType = "e2-standard-8",
    [string]$DiskSize = "100GB"
)

$ErrorActionPreference = "Stop"

if (-not $ProjectId) {
    throw "Provide -ProjectId (e.g. -ProjectId sffactorygpt)"
}

$SaName = "factory-vm-sa"
$SaEmail = "$SaName@$ProjectId.iam.gserviceaccount.com"

Write-Host "==> Setting active project to $ProjectId (zone: $Zone)"
gcloud config set project $ProjectId --quiet
if ($LASTEXITCODE -ne 0) { throw "Failed to set gcloud project" }

Write-Host "==> Enabling Compute Engine and Vertex AI APIs..."
gcloud services enable compute.googleapis.com aiplatform.googleapis.com --project=$ProjectId --quiet
if ($LASTEXITCODE -ne 0) { throw "Failed to enable GCP APIs" }

Write-Host "==> Checking service account $SaEmail..."
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gcloud iam service-accounts describe $SaEmail --project=$ProjectId --quiet 2>$null | Out-Null
$saExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevPref

if (-not $saExists) {
    Write-Host "==> Creating service account $SaEmail..."
    gcloud iam service-accounts create $SaName --project=$ProjectId --display-name="Software Factory GCE Runtime" --quiet
    if ($LASTEXITCODE -ne 0) { throw "Failed to create service account" }
}

Write-Host "==> Granting roles/aiplatform.user to $SaEmail..."
gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$SaEmail" `
    --role="roles/aiplatform.user" `
    --quiet | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Failed to bind roles/aiplatform.user" }

Write-Host "==> Checking firewall rule allow-factory-web..."
$ErrorActionPreference = "Continue"
gcloud compute firewall-rules describe allow-factory-web --project=$ProjectId --quiet 2>$null | Out-Null
$fwExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevPref

if (-not $fwExists) {
    Write-Host "==> Creating firewall rule allow-factory-web (ports 80, 443, 8080)..."
    gcloud compute firewall-rules create allow-factory-web `
        --project=$ProjectId `
        "--allow=tcp:80,tcp:443,tcp:8080" `
        --target-tags=software-factory `
        --description="Allow HTTP/HTTPS traffic to Software Factory Web UI" `
        --quiet
    if ($LASTEXITCODE -ne 0) { throw "Failed to create firewall rule" }
}

$startupScript = @'
#!/usr/bin/env bash
set -e
if ! command -v docker >/dev/null 2>&1; then
  apt-get update
  apt-get install -y ca-certificates curl gnupg
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
mkdir -p /opt/software-factory
chmod 777 /opt/software-factory
'@

$tmpStartup = Join-Path $env:TEMP ("sf-startup-" + [guid]::NewGuid().ToString("N") + ".sh")
[System.IO.File]::WriteAllText($tmpStartup, ($startupScript -replace "`r`n", "`n"), [System.Text.UTF8Encoding]::new($false))

try {
    Write-Host "==> Creating GCE VM $VmName ($MachineType, $DiskSize pd-ssd)..."
    gcloud compute instances create $VmName `
        --project=$ProjectId `
        --zone=$Zone `
        --machine-type=$MachineType `
        --boot-disk-size=$DiskSize `
        --boot-disk-type=pd-ssd `
        --image-family=ubuntu-2404-lts-amd64 `
        --image-project=ubuntu-os-cloud `
        --service-account=$SaEmail `
        --scopes=https://www.googleapis.com/auth/cloud-platform `
        --tags=software-factory `
        --metadata-from-file="startup-script=$tmpStartup" `
        --quiet
    if ($LASTEXITCODE -ne 0) { throw "Failed to create GCE VM" }
}
finally {
    Remove-Item -Force $tmpStartup -ErrorAction SilentlyContinue
}

$externalIp = gcloud compute instances describe $VmName --project=$ProjectId --zone=$Zone --format="get(networkInterfaces[0].accessConfigs[0].natIP)" --quiet
Write-Host ""
Write-Host "==> VM provisioned! External IP: $externalIp"
Write-Host "    Wait ~60s for Docker installation to finish, then run:"
Write-Host "    .\deploy\gcp\deploy.ps1 -ProjectId $ProjectId -Zone $Zone -VmName $VmName"
