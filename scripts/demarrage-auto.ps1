# GESTOCK IT : lancement automatique à l'ouverture de session Windows.
# Crée (ou retire avec -Retirer) un raccourci « GESTOCK IT » dans le dossier Démarrage
# de l'utilisateur. Il exécute lancer-gestock.bat : XAMPP (MySQL + Apache), npm start, navigateur.
# Pas besoin des droits administrateur.
#
#   powershell -ExecutionPolicy Bypass -File scripts\demarrage-auto.ps1           # activer
#   powershell -ExecutionPolicy Bypass -File scripts\demarrage-auto.ps1 -Retirer  # désactiver
param([switch]$Retirer)

$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$raccourci = Join-Path ([Environment]::GetFolderPath('Startup')) 'GESTOCK IT.lnk'

if ($Retirer) {
  if (Test-Path $raccourci) {
    Remove-Item $raccourci
    Write-Host 'Démarrage automatique désactivé.' -ForegroundColor Green
  } else {
    Write-Host 'Le démarrage automatique n''était pas activé.'
  }
  exit 0
}

$lanceur = Join-Path $racine 'lancer-gestock.bat'
if (-not (Test-Path $lanceur)) { throw "Lanceur introuvable : $lanceur" }

$shell = New-Object -ComObject WScript.Shell
$lien = $shell.CreateShortcut($raccourci)
$lien.TargetPath = $lanceur
$lien.WorkingDirectory = $racine
$lien.WindowStyle = 7   # fenêtre réduite
$lien.Description = 'Lance XAMPP et GESTOCK IT, puis ouvre l''application'
$icone = Join-Path $racine 'frontend\public\favicon.ico'
if (Test-Path $icone) { $lien.IconLocation = $icone }
$lien.Save()

Write-Host "Démarrage automatique activé : $raccourci" -ForegroundColor Green
Write-Host 'GESTOCK IT se lancera à chaque ouverture de session Windows.'
