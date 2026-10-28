param([string]$Target = 'src')
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$targetPath = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $Target))
if (-not $targetPath.StartsWith($projectRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'REA target must be inside this project. Use a dedicated authorized investigation for other software.'
}
if (-not (Test-Path -LiteralPath $targetPath -PathType Container)) { throw 'Target directory does not exist.' }
$rawPath = Join-Path $PSScriptRoot 'evidence.raw.json'
& npx.cmd --yes rea-agents@6.4.0 analyze-javascript-application $targetPath --json | Set-Content -LiteralPath $rawPath -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw "REA failed with exit code $LASTEXITCODE. See $rawPath." }
& node (Join-Path $PSScriptRoot 'summarize.mjs') $rawPath $Target
if ($LASTEXITCODE -ne 0) { throw 'REA evidence validation/summary failed.' }
