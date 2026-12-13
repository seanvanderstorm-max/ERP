param([ValidateSet('init','start','stop','status')][string]$Action='status')
$ErrorActionPreference='Stop'
$base = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../.local'))
$bin = Join-Path $base 'postgres/bin'
$data = Join-Path $base 'data'
$marker = Join-Path $base 'SYNTHETIC-ONLY'
if (!(Test-Path (Join-Path $bin 'pg_ctl.exe'))) { throw 'Portable PostgreSQL is missing; see README setup instructions.' }
if ($Action -eq 'init') {
  if (Test-Path $data) { throw 'Cluster path exists; initialization will not overwrite it.' }
  if (!(Test-Path $base)) { New-Item -ItemType Directory -Path $base | Out-Null }
  $adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $ownerPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $runtimePassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $pwfile = Join-Path $base 'bootstrap-password'
  [IO.File]::WriteAllText($pwfile,$adminPassword)
  try {
    & (Join-Path $bin 'initdb.exe') -D $data -U postgres -A scram-sha-256 --pwfile=$pwfile --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) { throw 'initdb failed' }
  } finally { Remove-Item -LiteralPath $pwfile -ErrorAction SilentlyContinue }
  Add-Content -LiteralPath (Join-Path $data 'postgresql.conf') -Value "`nlisten_addresses='127.0.0.1'`nport=55439`nmax_connections=30`n"
  [IO.File]::WriteAllText($marker,'Only synthetic ROOF Phase 1A development data. No production use.')
  $envText = "DATABASE_URL=postgresql://roof_ops_runtime:${runtimePassword}@127.0.0.1:55439/roof_phase1a_test`nMIGRATION_DATABASE_URL=postgresql://roof_ops_owner:${ownerPassword}@127.0.0.1:55439/roof_phase1a_test`nROOF_TEST_DATABASE=roof_phase1a_synthetic`nROOF_PG_BIN=$($bin.Replace('\','/'))`n"
  [IO.File]::WriteAllText((Join-Path $base 'development.env'),$envText)
  [IO.File]::WriteAllText((Join-Path $base 'admin.json'),(@{password=$adminPassword;ownerPassword=$ownerPassword;runtimePassword=$runtimePassword}|ConvertTo-Json))
}
if (!(Test-Path $marker)) { throw 'Synthetic-only cluster marker is required.' }
if ($Action -eq 'start' -or $Action -eq 'init') {
  # Wait only for pg_ctl. When output is redirected, the background postgres
  # process can otherwise inherit PowerShell's pipe and stall role creation.
  $logPath = Join-Path $base 'postgres.log'
  $ctl = Start-Process -FilePath (Join-Path $bin 'pg_ctl.exe') -ArgumentList @(
    '-D', ('"' + $data + '"'), '-l', ('"' + $logPath + '"'), '-w', 'start'
  ) -WindowStyle Hidden -PassThru
  try {
    $ctl.WaitForExit()
    if ($ctl.ExitCode -ne 0) { throw "pg_ctl start failed. Inspect $logPath" }
  } finally { $ctl.Dispose() }
}
if ($Action -eq 'init') {
  $secrets = Get-Content (Join-Path $base 'admin.json') -Raw | ConvertFrom-Json
  $previousPassword=$env:PGPASSWORD
  try {
    $env:PGPASSWORD=$secrets.password
    # CREATE DATABASE cannot execute within the multi-command transaction string.
    & (Join-Path $bin 'psql.exe') -h 127.0.0.1 -p 55439 -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE ROLE roof_ops_owner LOGIN PASSWORD '$($secrets.ownerPassword)' NOSUPERUSER NOBYPASSRLS" -c "CREATE ROLE roof_ops_runtime LOGIN PASSWORD '$($secrets.runtimePassword)' NOSUPERUSER NOBYPASSRLS" -c 'CREATE DATABASE roof_phase1a_test OWNER roof_ops_owner' -c 'CREATE DATABASE roof_phase1a_restore OWNER roof_ops_owner'
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic database bootstrap failed' }
    & (Join-Path $bin 'psql.exe') -h 127.0.0.1 -p 55439 -U postgres -d roof_phase1a_test -v ON_ERROR_STOP=1 -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c "COMMENT ON DATABASE roof_phase1a_test IS 'roof_phase1a_synthetic'"
    if ($LASTEXITCODE -ne 0) { throw 'Test database marker failed' }
    & (Join-Path $bin 'psql.exe') -h 127.0.0.1 -p 55439 -U postgres -d roof_phase1a_restore -v ON_ERROR_STOP=1 -c 'REVOKE CREATE ON SCHEMA public FROM PUBLIC' -c "COMMENT ON DATABASE roof_phase1a_restore IS 'roof_phase1a_synthetic_restore'"
    if ($LASTEXITCODE -ne 0) { throw 'Restore database marker failed' }
  } finally { $env:PGPASSWORD=$previousPassword }
}
if ($Action -eq 'stop') {
  & (Join-Path $bin 'pg_ctl.exe') -D $data -w -m fast stop
  if ($LASTEXITCODE -ne 0) { throw 'pg_ctl stop failed' }
}
if ($Action -eq 'status') { & (Join-Path $bin 'pg_ctl.exe') -D $data status }
