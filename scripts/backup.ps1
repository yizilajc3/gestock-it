# =====================================================================
# GESTOCK IT - Sauvegarde (Windows PowerShell, MariaDB XAMPP ou Docker)
#   .\scripts\backup.ps1                      -> .\backups
#   .\scripts\backup.ps1 -BackupDir D:\Sauvegardes -RetentionDays 60
# À planifier avec le Planificateur de tâches Windows (chaque nuit).
# =====================================================================
param(
  [string]$BackupDir = ".\backups",
  [int]$RetentionDays = 30
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
. "$PSScriptRoot\lib-db.ps1"

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$BackupDir = (Resolve-Path $BackupDir).Path
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dumpFile = Join-Path $BackupDir "gestock_$stamp.sql"

Write-Host "Sauvegarde de la base $script:DbName (mode $script:DbMode)..."
Export-Database $dumpFile
if ((Get-Content $dumpFile -Tail 1) -notmatch 'Dump completed') { throw "Sauvegarde incomplète : $dumpFile" }

# Pièces justificatives : volume Docker (déploiement) ou dossier local (développement)
$uploadsArchive = Join-Path $BackupDir "gestock_${stamp}_uploads.tar.gz"
if ($script:DbMode -eq 'docker' -and ($running -contains 'backend')) {
  docker compose exec -T backend tar -czf /tmp/uploads.tar.gz uploads
  docker compose cp "backend:/tmp/uploads.tar.gz" $uploadsArchive | Out-Null
  docker compose exec -T backend rm -f /tmp/uploads.tar.gz
} elseif (Test-Path backend\uploads) {
  tar -czf $uploadsArchive -C backend uploads
}

Get-ChildItem $BackupDir -Filter "gestock_$stamp*" | ForEach-Object {
  "$((Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower())  $($_.Name)"
} | Set-Content -Encoding ascii (Join-Path $BackupDir "gestock_$stamp.sha256")

Get-ChildItem $BackupDir -Filter 'gestock_*' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$RetentionDays) } | Remove-Item -Verbose

Write-Host "Sauvegarde terminée :"
Get-ChildItem $BackupDir -Filter "gestock_$stamp*" | Format-Table Name, Length -AutoSize
