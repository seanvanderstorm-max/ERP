# Starts the isolated local RoofUs stack. Run via "Run RoofUs Locally.cmd".
$ErrorActionPreference = 'Stop'
$local = Join-Path $PSScriptRoot '.local'
$envFile = Join-Path $local 'local.env'
$companyFile = Join-Path $local 'state/company.json'
$url = 'http://127.0.0.1:8787'
$issuer = 'http://127.0.0.1:5556/dex'
$hashPattern = '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'
$utf8 = [Text.UTF8Encoding]::new($false)

function New-RoofUsLocalSecret {
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = [byte[]]::new(24)
        $rng.GetBytes($bytes)
        return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
    } finally { $rng.Dispose() }
}

function Read-RoofUsOwnerHash {
    # Use stdin with an explicit LF. Never send the password in the process arguments.
    $password = Read-Host 'Local owner password (12+ characters, at most 72 UTF-8 bytes)' -AsSecureString
    $process = [Diagnostics.Process]::new()
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
    try {
        $clear = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        if ($clear.Length -lt 12 -or $utf8.GetByteCount($clear) -gt 72 -or $clear -match '[\x00\r\n]') {
            throw 'Use 12 or more characters and no more than 72 UTF-8 bytes.'
        }
        $process.StartInfo.FileName = (Get-Command docker -CommandType Application).Source
        $process.StartInfo.Arguments = 'run --rm -i httpd:2.4-alpine htpasswd -niBC 10 owner'
        $process.StartInfo.CreateNoWindow = $true
        $process.StartInfo.UseShellExecute = $false
        $process.StartInfo.RedirectStandardInput = $true
        $process.StartInfo.RedirectStandardOutput = $true
        [void]$process.Start()
        $inputBytes = $utf8.GetBytes($clear + [char]10)
        $process.StandardInput.BaseStream.Write($inputBytes, 0, $inputBytes.Length)
        $process.StandardInput.Close()
        $hash = $process.StandardOutput.ReadToEnd().Trim() -replace '^owner:', ''
        $process.WaitForExit()
        if ($process.ExitCode -ne 0 -or $hash -cnotmatch $hashPattern) {
            throw 'Could not generate a local sign-in hash. Check Docker can run httpd:2.4-alpine.'
        }
        return $hash
    } finally {
        if ($inputBytes) { [Array]::Clear($inputBytes, 0, $inputBytes.Length) }
        $clear = $null
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $password.Dispose()
        $process.Dispose()
    }
}

function Initialize-RoofUsLocal {
    Write-Host 'First run. Choose a local owner login for synthetic testing only.' -ForegroundColor Yellow
    $email = (Read-Host 'Local owner email').Trim()
    $name = (Read-Host 'Display name (letters, numbers, spaces, . or -)').Trim()
    # These values are also inserted into the Dex YAML template.
    if ($email -notmatch '^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' -or
        $name -notmatch '^[\p{L}\p{M}\p{N} .-]{1,100}$') { throw 'Invalid local email or display name.' }
    $hash = Read-RoofUsOwnerHash
    $userId = [guid]::NewGuid().ToString()
    $ownerPw = New-RoofUsLocalSecret
    $runtimePw = New-RoofUsLocalSecret
    $lines = @(
        "ROOF_AUTH_ORIGIN=$url",
        "ROOF_OIDC_ISSUER=$issuer",
        "DEX_ISSUER=$issuer",
        'ROOF_OIDC_CLIENT_ID=roofus',
        "ROOF_OIDC_CLIENT_SECRET=$(New-RoofUsLocalSecret)",
        "POSTGRES_PASSWORD=$(New-RoofUsLocalSecret)",
        "ROOF_OWNER_PASSWORD=$ownerPw",
        "ROOF_RUNTIME_PASSWORD=$runtimePw",
        'BACKUP_DIR=/backups',
        'KEEP=14',
        "DEX_OWNER_EMAIL='$email'",
        "DEX_OWNER_NAME='$name'",
        "DEX_OWNER_USERID=$userId",
        "DEX_OWNER_HASH='$hash'",
        "DATABASE_URL=postgresql://roof_ops_runtime:$runtimePw@db:5432/roofus",
        "MIGRATION_DATABASE_URL=postgresql://roof_ops_owner:$ownerPw@db:5432/roofus"
    )
    $company = @{
        tenantSlug='local'; entityCode='LOCAL'; entityName='Local development company'
        branches=@(@{code='MAIN'; name='Main office'})
        owner=@{issuer=$issuer; dexUserId=$userId; operator='run-local'; reason='Local owner membership'}
    } | ConvertTo-Json -Depth 5
    [IO.File]::WriteAllText($companyFile, $company, $utf8)
    [IO.File]::WriteAllLines($envFile, [string[]]$lines, $utf8)
}

function Repair-RoofUsLocalHash {
    # Earlier launchers wrote unquoted bcrypt strings. Compose can interpolate the dollar signs.
    $contents = [IO.File]::ReadAllText($envFile)
    $entries = [regex]::Matches($contents, '(?m)^DEX_OWNER_HASH=([^\r\n]*)')
    if ($entries.Count -ne 1) { throw 'Expected exactly one DEX_OWNER_HASH in deploy/.local/local.env.' }
    $value = $entries[0].Groups[1]
    $hash = $value.Value.Trim()
    if ($hash.StartsWith("'") -and $hash.EndsWith("'") -and $hash.Length -ge 2) {
        $hash = $hash.Substring(1, $hash.Length - 2)
    }
    if ($hash -cnotmatch $hashPattern) { throw 'Invalid local bcrypt hash. Restore deploy/.local/local.env from your local backup.' }
    if ($value.Value -ceq "'$hash'") { return $false }
    $patched = $contents.Remove($value.Index, $value.Length).Insert($value.Index, "'$hash'")
    $temporary = "$envFile.$([guid]::NewGuid()).tmp"
    try {
        [IO.File]::WriteAllText($temporary, $patched, $utf8)
        [IO.File]::Replace($temporary, $envFile, "$temporary.bak")
        Remove-Item -LiteralPath "$temporary.bak"
    } finally { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary } }
    return $true
}

function Invoke-RoofUsCompose([string[]]$Command) {
    & docker compose -f deploy/compose.local.yaml --env-file $envFile @Command
    if ($LASTEXITCODE -ne 0) { throw "Local RoofUs failed at docker compose $($Command -join ' ') (exit $LASTEXITCODE)." }
}

function Wait-RoofUsEndpoint($Uri, $Label, [scriptblock]$Check) {
    Write-Host "Waiting for $Label..."
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        try {
            $response = Invoke-RestMethod -Uri $Uri -TimeoutSec 3 -MaximumRedirection 0 -ErrorAction Stop
            if (& $Check $response) { return }
        } catch { # A local dependency may still be starting.
        }
        Start-Sleep -Seconds 2
    }
    throw "Timed out waiting for $Label at $Uri. Check docker compose -f deploy/compose.local.yaml --env-file deploy/.local/local.env logs --tail=40 app dex local-gateway"
}

Write-Host 'RoofUs local launcher' -ForegroundColor Cyan
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop and start its Linux engine.' }
& docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop and wait for Engine running, then retry.' }

New-Item -ItemType Directory -Force -Path (Join-Path $local 'backups'), (Join-Path $local 'state') | Out-Null
if (-not (Test-Path -LiteralPath $envFile)) { Initialize-RoofUsLocal }
if (-not (Test-Path -LiteralPath $companyFile -PathType Leaf)) { throw 'Restore the local state/company.json file before continuing.' }
$legacy = Repair-RoofUsLocalHash

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if ($legacy) {
        # Release the two old port bindings before moving them to the stable namespace.
        Invoke-RoofUsCompose @('stop', 'dex', 'app')
    }
    Invoke-RoofUsCompose @('up', '-d', 'net', 'db', 'dex', 'local-gateway')
    Wait-RoofUsEndpoint "$issuer/.well-known/openid-configuration" 'local sign-in' { param($r) $r.issuer -ceq $issuer }
    Invoke-RoofUsCompose @('up', '-d', '--build', 'app')
    Wait-RoofUsEndpoint "$url/health" 'RoofUs API' { param($r) $r.service -eq 'roof-operational-api' -and $r.status -eq 'ok' }
    Invoke-RoofUsCompose @('exec', '-T', 'app', 'node', 'dist/src/db/migrate.js')
    Invoke-RoofUsCompose @('exec', '-T', 'app', 'node', 'dist/scripts/bootstrap-company.js', '/state/company.json')
    Wait-RoofUsEndpoint "$url/ready" 'database readiness' { param($r) $r.status -eq 'ready' }
    Write-Host "RoofUs is running at $url/workspace with your local account. Use synthetic data only." -ForegroundColor Green
    Write-Host 'Stop later with docker compose -f deploy/compose.local.yaml --env-file deploy/.local/local.env down (data is kept)'
    Start-Process "$url/workspace"
} finally { Pop-Location }
