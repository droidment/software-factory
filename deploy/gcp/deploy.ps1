param(
    [string]$ProjectId = "sffactorygpt",
    [string]$Zone = "us-central1-a",
    [string]$VmName = "software-factory-vm",
    [string]$Domain = "factory.cleverpath.com",
    [string]$VertexLocation = "global",
    [string]$WebPort = "80",
    [string]$WebTlsPort = "443",
    [string]$GeminiModelFast = "gemini-4-hydrogen",
    [string]$GeminiModelPro = "gemini-4-neon",
    [string]$GitHubToken = $env:GITHUB_TOKEN,
    [string]$MaxConcurrency = "2"
)

$ErrorActionPreference = "Stop"

if (-not $ProjectId) {
    throw "Provide -ProjectId (e.g. -ProjectId sffactorygpt)"
}

$rootDir = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$archive = Join-Path $env:TEMP ("software-factory-bundle-" + [guid]::NewGuid().ToString("N") + ".tar.gz")

try {
    Write-Host "==> Creating clean deployment tarball from $rootDir..."
    tar.exe -czf $archive `
        --exclude=".git" `
        --exclude="node_modules" `
        --exclude="platform/*/node_modules" `
        --exclude="platform/*/dist" `
        --exclude="data" `
        --exclude=".factory" `
        --exclude="factory/jobs" `
        --exclude=".env" `
        -C $rootDir .
    if ($LASTEXITCODE -ne 0) { throw "tar.exe failed to package repository" }

    Write-Host "==> Copying bundle to $VmName ($Zone)..."
    gcloud compute scp --project=$ProjectId --zone=$Zone --quiet $archive "${VmName}:/tmp/software-factory-bundle.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw "gcloud compute scp failed" }
}
finally {
    Remove-Item -Force $archive -ErrorAction SilentlyContinue
}

$remoteTemplate = @'
set -euo pipefail
WAITED=0
until command -v docker >/dev/null 2>&1 && sudo docker compose version >/dev/null 2>&1; do
  if [ "$WAITED" -ge 180 ]; then
    echo "Timed out waiting for Docker installation on VM"
    exit 1
  fi
  echo "Waiting for Docker install..."
  sleep 5
  WAITED=$((WAITED + 5))
done
sudo mkdir -p /opt/software-factory
sudo tar -xzf /tmp/software-factory-bundle.tar.gz -C /opt/software-factory
rm -f /tmp/software-factory-bundle.tar.gz
cd /opt/software-factory
sudo tee /opt/software-factory/.env >/dev/null <<'ENVFILE'
GCP_PROJECT_ID=__PROJECT_ID__
VERTEX_LOCATION=__VERTEX_LOCATION__
GEMINI_MODEL_FAST=__GEMINI_MODEL_FAST__
GEMINI_MODEL_PRO=__GEMINI_MODEL_PRO__
WEB_PORT=__WEB_PORT__
WEB_TLS_PORT=__WEB_TLS_PORT__
SITE_ADDRESS=__SITE_ADDRESS__
FALLBACK_SITE_ADDRESS=__FALLBACK_SITE_ADDRESS__
GITHUB_TOKEN=__GITHUB_TOKEN__
MAX_CONCURRENCY=__MAX_CONCURRENCY__
ENVFILE
sudo docker compose up -d --build
'@
$externalIp = (gcloud compute instances describe $VmName --project=$ProjectId --zone=$Zone --format="get(networkInterfaces[0].accessConfigs[0].natIP)" --quiet).Trim()
$siteAddress = if ($Domain) { $Domain } else { ":80" }
$fallbackSiteAddress = if ($Domain -and $externalIp) { "http://${externalIp}" } else { "http://localhost:80" }
$remoteScript = (
    $remoteTemplate.
    Replace("__PROJECT_ID__", $ProjectId).
    Replace("__VERTEX_LOCATION__", $VertexLocation).
    Replace("__GEMINI_MODEL_FAST__", $GeminiModelFast).
    Replace("__GEMINI_MODEL_PRO__", $GeminiModelPro).
    Replace("__WEB_PORT__", $WebPort).
    Replace("__WEB_TLS_PORT__", $WebTlsPort).
    Replace("__SITE_ADDRESS__", $siteAddress).
    Replace("__FALLBACK_SITE_ADDRESS__", $fallbackSiteAddress).
    Replace("__GITHUB_TOKEN__", [string]$GitHubToken).
    Replace("__MAX_CONCURRENCY__", $MaxConcurrency)
) -replace "`r`n", "`n"

$remoteScriptFile = Join-Path $env:TEMP ("sf-remote-" + [guid]::NewGuid().ToString("N") + ".sh")
[System.IO.File]::WriteAllText($remoteScriptFile, $remoteScript, [System.Text.UTF8Encoding]::new($false))

try {
    Write-Host "==> Uploading remote setup script..."
    gcloud compute scp --project=$ProjectId --zone=$Zone --quiet $remoteScriptFile "${VmName}:/tmp/sf-deploy-remote.sh"
    if ($LASTEXITCODE -ne 0) { throw "Failed to upload remote deploy script" }
}
finally {
    Remove-Item -Force $remoteScriptFile -ErrorAction SilentlyContinue
}

Write-Host "==> Extracting, configuring .env, and starting Docker Compose on $VmName..."
gcloud compute ssh --project=$ProjectId --zone=$Zone --quiet $VmName --command="bash /tmp/sf-deploy-remote.sh && rm -f /tmp/sf-deploy-remote.sh"
if ($LASTEXITCODE -ne 0) { throw "Remote Docker Compose deployment failed" }

$url = if ($WebPort -eq "80") { "http://${externalIp}" } else { "http://${externalIp}:${WebPort}" }
Write-Host ""
Write-Host "==> Deployed! Open the Software Factory Web UI at:"
if ($Domain) {
    $domainUrl = if ($WebTlsPort -eq "443") { "https://${Domain}" } else { "https://${Domain}:${WebTlsPort}" }
    Write-Host "    $domainUrl"
    Write-Host "    $url (direct IP fallback)"
} else {
    Write-Host "    $url"
}
