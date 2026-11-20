# =====================================================================
# GESTOCK IT - Sauvegarde (Windows PowerShell)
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

# Variables de .env (POSTGRES_USER, POSTGRES_DB)
$envVars = @{}
if (Test-Path .env) {
  Get-Content .env | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2; $envVars[$k.Trim()] = $v.Trim()
  }
}
$dbUser = if ($envVars['POSTGRES_USER']) { $envVars['POSTGRES_USER'] } else { 'gestock' }
$dbName = if ($envVars['POSTGRES_DB']) { $envVars['POSTGRES_DB'] } else { 'gestock_it' }

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$dumpName = "gestock_$stamp.dump"

Write-Host "Sauvegarde de la base $dbName..."
# Le fichier est écrit DANS le conteneur puis copié (évite toute altération binaire par la console)
docker compose exec -T db pg_dump -U $dbUser -d $dbName --format=custom --compress=9 --no-owner -f "/tmp/$dumpName"
if ($LASTEXITCODE -ne 0) { throw "pg_dump a échoué" }
docker compose cp "db:/tmp/$dumpName" (Join-Path $BackupDir $dumpName) | Out-Null
docker compose exec -T db rm -f "/tmp/$dumpName"

# Pièces justificatives : volume Docker (déploiement) ou dossier local (développement)
$uploadsArchive = Join-Path $BackupDir "gestock_${stamp}_uploads.tar.gz"
$running = docker compose ps --status running --services
if ($running -contains 'backend') {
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
