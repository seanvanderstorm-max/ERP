$ErrorActionPreference='Stop'
$base=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../.local'))
$target=Join-Path $base 'postgres'
$archive=Join-Path $base 'postgresql-18.6-5.zip'
$url='https://get.enterprisedb.com/postgresql/postgresql-18.6-5-windows-x64-binaries.zip'
if (!(Test-Path $base)) {New-Item -ItemType Directory -Path $base | Out-Null}
if (!(Test-Path $archive)) {Invoke-WebRequest $url -OutFile $archive}
$expected='E2246BA91D22345BC3D017586C09EDE52D9DF180B1EEB480F050445F1CAD84E2'
$actual=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
if ($actual -ne $expected) {throw 'Archive differs from the recorded development artifact. Review the official source before changing the pinned hash.'}
# Digest pins this observed artifact; it is not a separately published vendor signature.
if (!(Test-Path (Join-Path $target 'bin/postgres.exe'))) {
  $zip=[IO.Compression.ZipFile]::OpenRead($archive)
  try {
    foreach($entry in $zip.Entries) {
      $parts=$entry.FullName.Replace('\','/').Split('/')
      if ($parts.Count -lt 3 -or $parts[0] -ne 'pgsql' -or $parts[1] -notin @('bin','lib','share')) {continue}
      $relative=[string]::Join('/', $parts[1..($parts.Count-1)])
      $destination=[IO.Path]::GetFullPath((Join-Path $target $relative))
      if (!$destination.StartsWith($target+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {throw 'Unsafe archive path'}
      if ($entry.FullName.EndsWith('/')) {[IO.Directory]::CreateDirectory($destination)|Out-Null;continue}
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))|Out-Null
      [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$destination,$false)
    }
  } finally {$zip.Dispose()}
}
@{source=$url;sha256=$actual;version='18.6';provenance='Official EDB archive linked by PostgreSQL; retrieved over HTTPS; observed hash pinned; executable unsigned';files='bin lib share only';scope='workspace-only synthetic development'}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $base 'postgres-provenance.json')
& (Join-Path $target 'bin/postgres.exe') --version
if (!(Test-Path (Join-Path $base 'SYNTHETIC-ONLY'))) {& (Join-Path $PSScriptRoot 'local-postgres.ps1') init}
else {Write-Output 'Portable runtime present; existing cluster left unchanged. Use local-postgres.ps1 start if stopped.'}
