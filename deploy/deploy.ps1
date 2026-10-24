# Deploys the RoofUs repository to the Netcup server and (re)starts the hosted stack.
# Launched by "Deploy RoofUs.cmd" / "First-Time Deploy RoofUs.cmd" in this folder.
# Uses the same SSH key as the Server Access shortcuts: %USERPROFILE%\.ssh\prospector_server_ed25519
param(
    [string]$ServerHost = '152.53.83.211',
    [string]$User = 'root',
    [string]$Key = "$env:USERPROFILE\.ssh\prospector_server_ed25519",
    [string]$Root = '/opt/roofus',
    [string]$HealthUrl = 'https://erp.seanharris.net/health',
    [switch]$Bootstrap,
    [switch]$OpenFirewall,
    [switch]$AddUser
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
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
$bundle = Join-Path $env:TEMP 'roofus-repo.tar.gz'
if (Test-Path $bundle) { Remove-Item $bundle -Force }
Push-Location $repo
try {
    & tar -czf $bundle `
        --exclude=node_modules --exclude=./dist --exclude=./.netlify --exclude=./.git --exclude=./releases `
        --exclude=./roofing-prospector --exclude=./roof-backend --exclude=./artifacts --exclude=./tmp --exclude=./.pytest_cache `
        --exclude=./services/roof-api/dist --exclude=./services/roof-api/.local --exclude=./.local --exclude=./.private `
        --exclude=./design --exclude=./handoff-evidence --exclude=./reports --exclude=./tools/rea --exclude=./.superpowers .
    if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
} finally { Pop-Location }
Write-Host ("bundle: {0} ({1} MB)" -f $bundle, [math]::Round((Get-Item $bundle).Length / 1MB, 1))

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

Step "Building and starting containers (first build takes several minutes)"
Remote "$compose up -d --build --remove-orphans"
# Config files are bind-mounted; a changed Caddyfile or dex.yaml does not recreate a running container.
Remote "$compose restart caddy dex"
# Dex reads users from .env; recreate it so newly added sign-ins are picked up.
Remote "$compose up -d --force-recreate dex"

Step "Waiting for the API container to be healthy"
Remote "bash $Root/repo/deploy/wait-healthy.sh"

Step "Applying database migrations"
Remote "$compose exec -T app node dist/src/db/migrate.js"

Step "Ensuring the company and first owner membership exist"
Remote "$compose exec -T app node dist/scripts/bootstrap-company.js /state/company.json"

Step "Ensuring memberships for extra users"
Remote "bash $Root/repo/deploy/apply-members.sh"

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
Write-Host "`nDeploy complete. Sign in at https://erp.seanharris.net/workspace" -ForegroundColor Green
