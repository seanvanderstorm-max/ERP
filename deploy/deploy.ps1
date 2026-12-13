# Deploys the RoofUs repository to the Netcup server and (re)starts the hosted stack.
# Launched by "Deploy RoofUs.cmd" / "First-Time Deploy RoofUs.cmd" in this folder.
param(
    [string]$ServerHost = $env:ROOF_DEPLOY_HOST,
    [string]$User = 'root',
    [string]$Key = $env:ROOF_DEPLOY_KEY,
    [string]$Root = '/opt/roofus',
    [string]$HealthUrl = 'https://erp.seanharris.net/health',
    [switch]$Bootstrap,
    [switch]$OpenFirewall,
    [switch]$AddUser
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (!$ServerHost -or !$Key) { throw 'Configure ROOF_DEPLOY_HOST and ROOF_DEPLOY_KEY on an authorized deployment machine.' }
$sshBase = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
$target = "$User@$ServerHost"
$compose = "cd $Root/repo && docker compose -f deploy/compose.yaml --env-file $Root/.env"
function Step($m) { Write-Host "`n== $m" -ForegroundColor Cyan }
# -n: give ssh no console stdin. Windows OpenSSH under PowerShell 5.1 otherwise waits on the console and never returns.
function Remote($cmd) { & ssh -n @sshBase $target $cmd; if ($LASTEXITCODE -ne 0) { throw "Remote step failed: $cmd" } }

Step "Checking SSH access to $ServerHost"
if (-not (Test-Path $Key)) { throw "SSH key not found at $Key" }
Remote 'echo ok'

Step "Packaging repository (source, docs, deploy; no node_modules, builds, private data or research payloads)"
$bundle = Join-Path $env:TEMP ("roofus-repo-" + [guid]::NewGuid().ToString('N') + '.tar.gz')
# Explicit build inputs, recursive private/runtime exclusions, no symlinks and
# a complete archive-entry check. This also excludes deploy/.local at any depth.
& node (Join-Path $PSScriptRoot 'package.mjs') --root $repo --output $bundle
if ($LASTEXITCODE -ne 0) { throw 'Source-only packaging or archive validation failed; nothing uploaded' }
Write-Host ("bundle: {0} ({1} MB)" -f $bundle, [math]::Round((Get-Item $bundle).Length / 1MB, 1))

if (-not $Bootstrap) {
    Step "Pre-release backup and isolated restore verification (required before upload)"
    Remote "$compose exec -T app ops/backup.sh"
    Remote "$compose exec -T app ops/restore-verify.sh"
}

Step "Uploading"
Remote "mkdir -p $Root/repo"
& scp @sshBase $bundle "$target`:$Root/roofus-repo.tar.gz"
if ($LASTEXITCODE -ne 0) { throw 'scp failed' }
Remote "cd $Root/repo && tar -xzf ../roofus-repo.tar.gz && rm ../roofus-repo.tar.gz && chmod +x deploy/*.sh"

if ($Bootstrap) {
    Step "Server bootstrap (you will be asked for the owner login email and password)"
    $flag = if ($OpenFirewall) { '--open-firewall' } else { '' }
    & ssh @sshBase -t $target "bash $Root/repo/deploy/server-bootstrap.sh $flag"
    if ($LASTEXITCODE -ne 0) { throw 'bootstrap failed' }
}

if ($AddUser) {
    Step "Adding a user (type the new person's email, name and password in this window)"
    & ssh @sshBase -t $target "bash $Root/repo/deploy/add-user.sh"
    if ($LASTEXITCODE -ne 0) { throw 'add user failed' }
}

Step "Repairing .env quoting if needed"
Remote "bash $Root/repo/deploy/fix-env.sh"

if ($Bootstrap) {
    Step "Building and starting containers (first build takes several minutes)"
    Remote "$compose up -d --build --remove-orphans"
} else {
    Step "Building the new app image while the existing app continues serving"
    Remote "$compose build app"
    # Routine releases require additive, backward-compatible migrations. The
    # existing net/db containers stay running; this command does not start the API.
    Step "Applying migrations from the new image before replacing the app"
    Remote "$compose run --rm --no-deps app node dist/src/db/migrate.js"
    Step "Starting the already-built release"
    Remote "$compose up -d --no-build --remove-orphans"
}
# Config files are bind-mounted; a changed Caddyfile or dex.yaml does not recreate a running container.
Remote "$compose restart caddy dex"
# Dex reads users from .env; recreate it so newly added sign-ins are picked up.
Remote "$compose up -d --force-recreate dex"

Step "Waiting for the API container to be healthy"
Remote "bash $Root/repo/deploy/wait-healthy.sh"

if ($Bootstrap) {
    Step "Applying first-install database migrations"
    Remote "$compose exec -T app node dist/src/db/migrate.js"
}

Step "Ensuring the company and first owner membership exist"
Remote "$compose exec -T app node dist/scripts/bootstrap-company.js /state/company.json"

Step "Ensuring memberships for extra users"
Remote "bash $Root/repo/deploy/apply-members.sh"
# Existing members keep their grants. A managed full-access refresh is a separate,
# explicit operator command; deployment never automatically elevates memberships.

Step "Public health check: $HealthUrl"
$ok = $false
for ($i = 0; $i -lt 18 -and -not $ok; $i++) {
    try { $h = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 10; $r = Invoke-RestMethod -Uri ($HealthUrl -replace '/health$','/ready') -TimeoutSec 10; $ok = $true; Write-Host ("healthy: " + ($h | ConvertTo-Json -Compress) + " ready: " + ($r | ConvertTo-Json -Compress)) -ForegroundColor Green }
    catch { Start-Sleep -Seconds 10 }
}
if (-not $ok) {
    Write-Host "Public health check did not pass yet. On a first deploy this is usually DNS still propagating or the certificate still being issued; wait a few minutes and run Deploy RoofUs.cmd again." -ForegroundColor Yellow
    Write-Host "Server-side check: ssh root@$ServerHost `"$compose ps && $compose logs --tail=50 caddy app`""
    exit 2
}
Step "Post-release backup and isolated restore verification (required for completion)"
Remote "$compose exec -T app ops/backup.sh"
Remote "$compose exec -T app ops/restore-verify.sh"
Write-Host "`nDeploy complete. Sign in at https://erp.seanharris.net/workspace" -ForegroundColor Green
