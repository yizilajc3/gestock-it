# =====================================================================
# GESTOCK IT - Restauration (Windows PowerShell)
#   .\scripts\restore.ps1 -File .\backups\gestock_20261120_020000.dump -Verify
#       Restauration de contrôle dans une base temporaire (aucune donnée touchée)
#   .\scripts\restore.ps1 -File .\backups\gestock_20261120_020000.dump
#       REMPLACE la base actuelle (confirmation demandée ; -Force pour l'automatiser)
# =====================================================================
param(
  [Parameter(Mandatory = $true)][string]$File,
  [switch]$Verify,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path $File)) { throw "Fichier introuvable : $File" }

$envVars = @{}
if (Test-Path .env) {
  Get-Content .env | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $envVars[$k.Trim()] = $v.Trim() }
}
$dbUser = if ($envVars['POSTGRES_USER']) { $envVars['POSTGRES_USER'] } else { 'gestock' }
$dbName = if ($envVars['POSTGRES_DB']) { $envVars['POSTGRES_DB'] } else { 'gestock_it' }

function Invoke-Psql([string]$Db, [string]$Sql) {
  $out = docker compose exec -T db psql -U $dbUser -d $Db -v ON_ERROR_STOP=1 -tA -c $Sql
  if ($LASTEXITCODE -ne 0) { throw "psql a échoué : $Sql" }
  return $out
}
function Get-Counts([string]$Db) {
  Invoke-Psql $Db "SELECT 'articles=' || (SELECT count(*) FROM articles) || ' mouvements=' || (SELECT count(*) FROM stock_movements) || ' audit=' || (SELECT count(*) FROM audit_logs) || ' utilisateurs=' || (SELECT count(*) FROM users)"
}
function Restore-Into([string]$Db) {
  docker compose cp $File "db:/tmp/restore.dump" | Out-Null
  docker compose exec -T db pg_restore -U $dbUser -d $Db --no-owner --exit-on-error /tmp/restore.dump
  $code = $LASTEXITCODE
  docker compose exec -T db rm -f /tmp/restore.dump
  if ($code -ne 0) { throw "pg_restore a échoué" }
}

if ($Verify) {
  $check = "${dbName}_verification_$PID"
  Invoke-Psql 'postgres' "CREATE DATABASE `"$check`"" | Out-Null
  try {
    Restore-Into $check
    Write-Host "Sauvegarde : $(Get-Counts $check)"
    Write-Host "Base live  : $(Get-Counts $dbName)"
    $gaps = Invoke-Psql $check "SELECT count(*) FROM v_stock_state WHERE ecart <> 0"
    if ($gaps -eq '0') { Write-Host "Sauvegarde valide : stocks cohérents avec l'historique." } else { throw "$gaps écart(s) de stock dans la sauvegarde" }
  } finally {
    Invoke-Psql 'postgres' "DROP DATABASE IF EXISTS `"$check`"" | Out-Null
  }
  return
}

if (-not $Force) {
  $answer = Read-Host "La base $dbName va être REMPLACÉE. Tapez RESTAURER pour confirmer"
  if ($answer -ne 'RESTAURER') { Write-Host 'Annulé.'; return }
}
Write-Host 'Sauvegarde de sécurité de la base actuelle...'
& "$PSScriptRoot\backup.ps1" -BackupDir '.\backups\avant-restauration' | Out-Null

$running = (docker compose ps --status running --services) -contains 'backend'
if ($running) { docker compose stop backend | Out-Null }

Write-Host 'Restauration...'
Invoke-Psql 'postgres' "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$dbName' AND pid <> pg_backend_pid()" | Out-Null
Invoke-Psql 'postgres' "DROP DATABASE `"$dbName`"" | Out-Null
Invoke-Psql 'postgres' "CREATE DATABASE `"$dbName`"" | Out-Null
Restore-Into $dbName

$uploads = $File -replace '\.dump$', '_uploads.tar.gz'
if ($running) {
  docker compose start backend | Out-Null
  if (Test-Path $uploads) {
    docker compose cp $uploads "backend:/tmp/uploads.tar.gz" | Out-Null
    # Le fichier copié appartient à root : extraction en root puis propriété rendue à l'utilisateur de l'API
    docker compose exec -T -u root backend sh -c 'rm -rf /app/uploads/* && tar -xzf /tmp/uploads.tar.gz -C /app && chown -R app:app /app/uploads && rm -f /tmp/uploads.tar.gz'
  }
} elseif (Test-Path $uploads) {
  tar -xzf $uploads -C backend
}
Write-Host "Restauration terminée : $(Get-Counts $dbName)"
