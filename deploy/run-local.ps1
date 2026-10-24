# Starts RoofUs on this computer at http://127.0.0.1:8787 using Docker Desktop.
# Launched by "Run RoofUs Locally.cmd" in the repository root.
$ErrorActionPreference = 'Stop'
$deploy = $PSScriptRoot
$local = Join-Path $deploy '.local'
$envFile = Join-Path $local 'local.env'
$url = 'http://127.0.0.1:8787'
function Say($m, $c = 'Cyan') { Write-Host $m -ForegroundColor $c }
Say "RoofUs local launcher"

$dockerOk = $false
if (Get-Command docker -ErrorAction SilentlyContinue) { & docker info *> $null; if ($LASTEXITCODE -eq 0) { $dockerOk = $true } }
if (-not $dockerOk) {
    Say "Docker Desktop is not running (or not installed)." Yellow
    Say "RoofUs runs on PostgreSQL in Docker so your laptop behaves exactly like the server."
    Say "1. Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
    Say "2. Open it and wait for 'Engine running'. 3. Double-click 'Run RoofUs Locally.cmd' again."
    exit 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $local 'backups'), (Join-Path $local 'state') | Out-Null
if (-not (Test-Path $envFile)) {
    Say "First run: creating your local owner login (stored only on this computer)." Yellow
    $email = Read-Host 'Owner email for local sign-in'
    $name = Read-Host 'Owner display name'
    $pw = Read-Host 'Owner password (12+ characters)'
    if ($pw.Length -lt 12) { throw 'Password too short' }
    $hash = (& docker run --rm httpd:2.4-alpine htpasswd -nbBC 10 '' $pw).Trim().TrimStart(':')
    if (-not $hash.StartsWith('$2')) { throw 'Could not create the password hash (docker run httpd:2.4-alpine failed)' }
    $rand = { -join ((1..48) | ForEach-Object { '{0:x}' -f (Get-Random -Maximum 16) }) }
    $userId = [guid]::NewGuid().ToString()
    @(
        'ROOF_AUTH_ORIGIN=http://127.0.0.1:8787',
        'ROOF_OIDC_ISSUER=http://127.0.0.1:5556/dex',
        'DEX_ISSUER=http://127.0.0.1:5556/dex',
        'ROOF_OIDC_CLIENT_ID=roofus',
        "ROOF_OIDC_CLIENT_SECRET=$(& $rand)",
        "POSTGRES_PASSWORD=$(& $rand)",
        "ROOF_OWNER_PASSWORD=$(& $rand)",
        "ROOF_RUNTIME_PASSWORD=$(& $rand)",
        'BACKUP_DIR=/backups',
        'KEEP=14',
        "DEX_OWNER_EMAIL=$email",
        "DEX_OWNER_NAME=$name",
        "DEX_OWNER_USERID=$userId",
        "DEX_OWNER_HASH=$hash"
    ) | Set-Content -Path $envFile -Encoding ascii
    # Runtime/migration URLs are derived from the generated passwords.
    $lines = Get-Content $envFile
    $ownerPw = ($lines | Where-Object { $_ -like 'ROOF_OWNER_PASSWORD=*' }).Split('=')[1]
    $runtimePw = ($lines | Where-Object { $_ -like 'ROOF_RUNTIME_PASSWORD=*' }).Split('=')[1]
    Add-Content -Path $envFile -Encoding ascii -Value @("DATABASE_URL=postgresql://roof_ops_runtime:$runtimePw@db:5432/roofus", "MIGRATION_DATABASE_URL=postgresql://roof_ops_owner:$ownerPw@db:5432/roofus")
    @{tenantSlug='local'; entityCode='LOCAL'; entityName='Local development company'; branches=@(@{code='MAIN'; name='Main office'}); owner=@{issuer='http://127.0.0.1:5556/dex'; dexUserId=$userId; operator='run-local'; reason='Local owner membership'}} | ConvertTo-Json -Depth 5 | Set-Content -Path (Join-Path $local 'state\company.json') -Encoding ascii
}

Push-Location (Split-Path -Parent $deploy)
try {
    Say "Starting database, identity provider and app (first run builds the image; later runs take seconds)..."
    & docker compose -f deploy/compose.local.yaml --env-file $envFile up -d --build
    if ($LASTEXITCODE -ne 0) { throw 'docker compose failed' }
    Say "Waiting for the app to report healthy..."
    $healthy = $false
    for ($i = 0; $i -lt 60 -and -not $healthy; $i++) { try { $h = Invoke-RestMethod "$url/health" -TimeoutSec 3; $healthy = $true } catch { Start-Sleep -Seconds 2 } }
    if (-not $healthy) { Say "The app did not report healthy. Recent logs:" Yellow; & docker compose -f deploy/compose.local.yaml --env-file $envFile logs --tail=40 app; exit 2 }
    Say "Applying database migrations and ensuring the local company exists..."
    & docker compose -f deploy/compose.local.yaml --env-file $envFile exec -T app node dist/src/db/migrate.js
    & docker compose -f deploy/compose.local.yaml --env-file $envFile exec -T app node dist/scripts/bootstrap-company.js /state/company.json
    Say "" ; Say "RoofUs is running at $url/workspace  (sign in with the local owner email/password you chose)" Green
    Say "Stop later with:  docker compose -f deploy/compose.local.yaml --env-file deploy\.local\local.env down   (data is kept)"
    Start-Process "$url/workspace"
} finally { Pop-Location }
