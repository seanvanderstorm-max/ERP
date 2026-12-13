# One RoofUs maintenance action on the server over SSH (used by the .cmd files in this folder).
param(
    [Parameter(Mandatory)][ValidateSet('restore-verify','backup','logs','status','migrate')][string]$Action,
    [string]$ServerHost = $env:ROOF_DEPLOY_HOST,
    [string]$User = 'root',
    [string]$Key = $env:ROOF_DEPLOY_KEY,
    [string]$Root = '/opt/roofus'
)
$ErrorActionPreference = 'Stop'
if (!$ServerHost -or !$Key) { throw 'Configure ROOF_DEPLOY_HOST and ROOF_DEPLOY_KEY on an authorized deployment machine.' }
$sshBase = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
$target = "$User@$ServerHost"
$compose = "cd $Root/repo && docker compose -f deploy/compose.yaml --env-file $Root/.env"
switch ($Action) {
  'restore-verify' { & ssh -n @sshBase $target "$compose exec -T app ops/restore-verify.sh" }
  'backup'         { & ssh -n @sshBase $target "$compose exec -T app ops/backup.sh" }
  'migrate'        { & ssh -n @sshBase $target "$compose exec -T app node dist/src/db/migrate.js" }
  'logs'           { & ssh -n @sshBase $target "$compose logs --tail=120 app caddy dex" }
  'status'         { & ssh -n @sshBase $target "$compose ps" }
}
exit $LASTEXITCODE
