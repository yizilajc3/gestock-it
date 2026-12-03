# =====================================================================
# GESTOCK IT - fonctions communes aux scripts PowerShell de sauvegarde
# (inclus par backup.ps1 et restore.ps1 avec « . »)
#
# Mode Docker (conteneur « db » en service) ou local (MariaDB de XAMPP,
# connexion lue dans DATABASE_URL de backend\.env, outils dans $env:MYSQL_BIN
# ou C:\xampp\mysql\bin). Les mots de passe passent par MYSQL_PWD.
#
#   Export-Database <fichier.sql>        dump complet (structure, données, triggers, fonctions)
#   Invoke-Sql <base> <requête>          exécute une requête, renvoie le résultat brut
#   Import-SqlFile <base> <fichier.sql>  charge un fichier SQL dans la base
# =====================================================================

function Read-DotEnv([string]$Path) {
  $vars = @{}
  if (Test-Path $Path) {
    Get-Content $Path | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object {
      $k, $v = $_ -split '=', 2; $vars[$k.Trim()] = $v.Trim()
    }
  }
  return $vars
}

# Docker absent ou arrêté (installation XAMPP) : mode local, sans erreur
$running = @()
if (Get-Command docker -ErrorAction SilentlyContinue) {
  try { $running = @(docker compose ps --status running --services 2>$null) } catch { $running = @() }
}
if ($running -contains 'db') {
  $script:DbMode = 'docker'
  $rootEnv = Read-DotEnv '.env'
  $script:DbName = if ($rootEnv['DB_NAME']) { $rootEnv['DB_NAME'] } else { 'gestock_it' }

  function Invoke-InDb([string]$Command) {
    docker compose exec -T db sh -c "MYSQL_PWD=`"`$MARIADB_ROOT_PASSWORD`" exec $Command"
    if ($LASTEXITCODE -ne 0) { throw "Commande MariaDB en échec : $Command" }
  }
  function Export-Database([string]$File) {
    Invoke-InDb "mariadb-dump -uroot --single-transaction --routines --triggers --events --hex-blob --default-character-set=utf8mb4 --result-file=/tmp/gestock_dump.sql $script:DbName"
    docker compose cp "db:/tmp/gestock_dump.sql" $File | Out-Null
    docker compose exec -T db rm -f /tmp/gestock_dump.sql
  }
  function Invoke-Sql([string]$Db, [string]$Sql) {
    $escaped = $Sql.Replace("'", "'\''")
    Invoke-InDb "mariadb -uroot -N --default-character-set=utf8mb4 $Db -e '$escaped'"
  }
  function Import-SqlFile([string]$Db, [string]$File) {
    docker compose cp $File "db:/tmp/gestock_restore.sql" | Out-Null
    try { Invoke-InDb "mariadb -uroot --default-character-set=utf8mb4 $Db -e 'source /tmp/gestock_restore.sql'" }
    finally { docker compose exec -T db rm -f /tmp/gestock_restore.sql }
  }
} else {
  $script:DbMode = 'local'
  $url = if ($env:DATABASE_URL) { $env:DATABASE_URL } else { (Read-DotEnv 'backend\.env')['DATABASE_URL'] }
  if ($url -notmatch '^mysql://([^:]+):([^@]*)@([^:/]+):?(\d*)/([^?]+)') {
    throw 'DATABASE_URL introuvable ou invalide (attendu : mysql://utilisateur:motdepasse@hote:port/base)'
  }
  $script:DbUser = $Matches[1]; $env:MYSQL_PWD = [uri]::UnescapeDataString($Matches[2])
  $script:DbHost = $Matches[3]; $script:DbPort = if ($Matches[4]) { $Matches[4] } else { '3306' }; $script:DbName = $Matches[5]
  $bin = if ($env:MYSQL_BIN) { $env:MYSQL_BIN } elseif (Test-Path 'C:\xampp\mysql\bin') { 'C:\xampp\mysql\bin' } else { '' }
  $script:MysqlExe = if ($bin) { Join-Path $bin 'mysql.exe' } else { 'mysql' }
  $script:DumpExe = if ($bin) { Join-Path $bin 'mysqldump.exe' } else { 'mysqldump' }
  $script:Conn = @("-u$script:DbUser", "-h$script:DbHost", "-P$script:DbPort", '--default-character-set=utf8mb4')

  function Export-Database([string]$File) {
    & $script:DumpExe @script:Conn --single-transaction --routines --triggers --events --hex-blob "--result-file=$File" $script:DbName
    if ($LASTEXITCODE -ne 0) { throw 'mysqldump a échoué' }
  }
  function Invoke-Sql([string]$Db, [string]$Sql) {
    $out = & $script:MysqlExe @script:Conn -N $Db -e $Sql
    if ($LASTEXITCODE -ne 0) { throw "Requête en échec : $Sql" }
    return $out
  }
  function Import-SqlFile([string]$Db, [string]$File) {
    $path = (Resolve-Path $File).Path.Replace('\', '/')
    & $script:MysqlExe @script:Conn $Db -e "source $path"
    if ($LASTEXITCODE -ne 0) { throw 'Chargement du fichier SQL en échec' }
  }
}
