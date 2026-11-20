# =====================================================================
# GESTOCK IT - Restauration (Windows PowerShell, MariaDB XAMPP ou Docker)
#   .\scripts\restore.ps1 -File .\backups\gestock_20261120_020000.sql -Verify
#       Restauration de contrôle dans une base temporaire (aucune donnée touchée)
#   .\scripts\restore.ps1 -File .\backups\gestock_20261120_020000.sql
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
$File = (Resolve-Path $File).Path
. "$PSScriptRoot\lib-db.ps1"

function Get-Counts([string]$Db) {
  Invoke-Sql $Db "SELECT CONCAT('articles=', (SELECT COUNT(*) FROM articles), ' mouvements=', (SELECT COUNT(*) FROM stock_movements), ' audit=', (SELECT COUNT(*) FROM audit_logs), ' utilisateurs=', (SELECT COUNT(*) FROM users))"
}
$create = "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"

if ($Verify) {
  $check = "${script:DbName}_verification_$PID"
  Write-Host "Restauration de contrôle dans $check (mode $script:DbMode)..."
  Invoke-Sql $script:DbName "CREATE DATABASE ``$check`` $create" | Out-Null
  try {
    Import-SqlFile $check $File
    Write-Host "Sauvegarde : $(Get-Counts $check)"
    Write-Host "Base live  : $(Get-Counts $script:DbName)"
    $gaps = Invoke-Sql $check "SELECT COUNT(*) FROM v_stock_state WHERE ecart <> 0"
    if ("$gaps".Trim() -eq '0') { Write-Host "Sauvegarde valide : stocks cohérents avec l'historique." } else { throw "$gaps écart(s) de stock dans la sauvegarde" }
  } finally {
    Invoke-Sql $script:DbName "DROP DATABASE IF EXISTS ``$check``" | Out-Null
  }
  return
}

if (-not $Force) {
  $answer = Read-Host "La base $script:DbName va être REMPLACÉE. Tapez RESTAURER pour confirmer"
  if ($answer -ne 'RESTAURER') { Write-Host 'Annulé.'; return }
}
Write-Host 'Sauvegarde de sécurité de la base actuelle...'
& "$PSScriptRoot\backup.ps1" -BackupDir '.\backups\avant-restauration' | Out-Null

$backendRunning = $script:DbMode -eq 'docker' -and ($running -contains 'backend')
if ($backendRunning) { docker compose stop backend | Out-Null }

Write-Host 'Restauration...'
Invoke-Sql $script:DbName "DROP DATABASE ``$($script:DbName)``; CREATE DATABASE ``$($script:DbName)`` $create" | Out-Null
Import-SqlFile $script:DbName $File

$uploads = $File -replace '\.sql$', '_uploads.tar.gz'
if ($backendRunning) {
  docker compose start backend | Out-Null
  if (Test-Path $uploads) {
    docker compose cp $uploads "backend:/tmp/uploads.tar.gz" | Out-Null
    # Le fichier copié appartient à root : extraction en root puis propriété rendue à l'utilisateur de l'API
    docker compose exec -T -u root backend sh -c 'rm -rf /app/uploads/* && tar -xzf /tmp/uploads.tar.gz -C /app && chown -R app:app /app/uploads && rm -f /tmp/uploads.tar.gz'
  }
} elseif (Test-Path $uploads) {
  tar -xzf $uploads -C backend
}
Write-Host "Restauration terminée : $(Get-Counts $script:DbName)"
