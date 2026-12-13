# Run the existing backup and restore verification steps in sequence.
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'remote.ps1') -Action backup
if ($LASTEXITCODE -ne 0) { throw 'Backup failed. Restore check cancelled.' }
& (Join-Path $PSScriptRoot 'remote.ps1') -Action restore-verify
exit $LASTEXITCODE
