# GESTOCK IT : lance XAMPP (MySQL + Apache), puis l'application (npm start),
# puis ouvre l'application dans le navigateur.
# Ce qui tourne déjà n'est pas relancé : le script peut être exécuté plusieurs fois sans risque.
#
#   powershell -ExecutionPolicy Bypass -File scripts\lancer-gestock.ps1 [-Xampp C:\xampp] [-SansApache] [-SansNavigateur]
param(
  [string]$Xampp = 'C:\xampp',
  [switch]$SansApache,
  [switch]$SansNavigateur
)

$ErrorActionPreference = 'Stop'
$racine = Split-Path -Parent $PSScriptRoot
$host.UI.RawUI.WindowTitle = 'GESTOCK IT - démarrage'

function Write-Etape([string]$texte) { Write-Host "-> $texte" -ForegroundColor Cyan }

function Test-Port([int]$port) {
  [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

function Wait-Port([int]$port, [int]$secondes, [string]$nom) {
  for ($i = 0; $i -lt $secondes; $i++) {
    if (Test-Port $port) { return }
    Start-Sleep -Seconds 1
  }
  throw "$nom ne répond pas sur le port $port après $secondes secondes."
}

function Test-Application([string]$url) {
  try {
    (Invoke-WebRequest -Uri "$url/api/health" -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200
  } catch { $false }
}

function Stop-AvecMessage([string]$message) {
  Write-Host ''
  Write-Host "ERREUR : $message" -ForegroundColor Red
  Write-Host 'Appuyez sur Entrée pour fermer.'
  [void](Read-Host)
  exit 1
}

try {
  # Port de l'application : ligne PORT= de backend\.env (4000 par défaut)
  $port = 4000
  $envFile = Join-Path $racine 'backend\.env'
  if (Test-Path $envFile) {
    $ligne = Select-String -Path $envFile -Pattern '^\s*PORT\s*=\s*(\d+)' | Select-Object -First 1
    if ($ligne) { $port = [int]$ligne.Matches[0].Groups[1].Value }
  }
  $url = "http://localhost:$port"

  # 1. MySQL (MariaDB de XAMPP)
  if (Test-Port 3306) {
    Write-Etape 'MySQL est déjà démarré.'
  } else {
    $mysqld = Join-Path $Xampp 'mysql\bin\mysqld.exe'
    if (-not (Test-Path $mysqld)) { throw "MySQL introuvable : $mysqld" }
    Write-Etape 'Démarrage de MySQL...'
    Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=`"$Xampp\mysql\bin\my.ini`"", '--standalone' `
      -WorkingDirectory $Xampp -WindowStyle Hidden
    Wait-Port 3306 60 'MySQL'
    Write-Etape 'MySQL démarré.'
  }

  # 2. Apache
  if ($SansApache) {
    Write-Etape 'Apache ignoré (-SansApache).'
  } elseif (Test-Port 80) {
    Write-Etape 'Apache (ou un autre serveur web) occupe déjà le port 80.'
  } else {
    $httpd = Join-Path $Xampp 'apache\bin\httpd.exe'
    if (-not (Test-Path $httpd)) { throw "Apache introuvable : $httpd" }
    Write-Etape 'Démarrage d''Apache...'
    Start-Process -FilePath $httpd -WorkingDirectory $Xampp -WindowStyle Hidden
    try { Wait-Port 80 30 'Apache'; Write-Etape 'Apache démarré.' }
    catch { Write-Host "   Attention : $($_.Exception.Message) GESTOCK IT n'en a pas besoin, on continue." -ForegroundColor Yellow }
  }

  # 3. Application (npm start dans sa propre fenêtre, réduite)
  if (Test-Application $url) {
    Write-Etape "GESTOCK IT est déjà démarré sur $url."
  } elseif (Test-Port $port) {
    throw "Le port $port est occupé par un autre programme. Libérez-le ou changez PORT dans backend\.env."
  } else {
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'Node.js n''est pas installé (https://nodejs.org).' }
    if (-not (Test-Path (Join-Path $racine 'backend\node_modules')) -or -not (Test-Path (Join-Path $racine 'frontend\node_modules'))) {
      Write-Etape 'Installation des dépendances (première fois)...'
      & npm --prefix $racine run installer
      if ($LASTEXITCODE -ne 0) { throw 'npm run installer a échoué.' }
    }
    if (-not (Test-Path (Join-Path $racine 'backend\dist\server.js')) -or -not (Test-Path (Join-Path $racine 'frontend\dist\index.html'))) {
      Write-Etape 'Compilation de l''application (première fois)...'
      & npm --prefix $racine run build
      if ($LASTEXITCODE -ne 0) { throw 'npm run build a échoué.' }
    }
    Write-Etape 'Démarrage de GESTOCK IT (npm start)...'
    $commande = "title GESTOCK IT - serveur (fermer cette fenetre arrete l'application) & npm start"
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/k', $commande -WorkingDirectory $racine -WindowStyle Minimized

    $pret = $false
    for ($i = 0; $i -lt 120; $i++) {
      if (Test-Application $url) { $pret = $true; break }
      Start-Sleep -Seconds 1
    }
    if (-not $pret) { throw "GESTOCK IT ne répond pas sur $url après 2 minutes. Ouvrez la fenêtre « GESTOCK IT - serveur » pour voir l'erreur." }
    Write-Etape "GESTOCK IT est prêt sur $url."
  }

  # 4. Navigateur
  if (-not $SansNavigateur) {
    Write-Etape "Ouverture de $url"
    Start-Process $url
  }
  Start-Sleep -Seconds 2
} catch {
  Stop-AvecMessage $_.Exception.Message
}
