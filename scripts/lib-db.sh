# =====================================================================
# GESTOCK IT - fonctions communes aux scripts de sauvegarde / restauration
# (fichier inclus par backup.sh et restore.sh, pas à exécuter seul)
#
# Fournit DB_MODE (docker | local), DB_NAME et :
#   db_dump              écrit le dump SQL complet de DB_NAME sur la sortie standard
#   db_sql   <base> ...  exécute du SQL (arguments du client mysql), ex. db_sql gestock_it -e "SELECT 1"
#   db_load  <base>      charge un fichier SQL lu sur l'entrée standard
# Les mots de passe passent par la variable MYSQL_PWD, jamais en argument visible.
# =====================================================================

if docker compose ps --status running --services 2>/dev/null | grep -q '^db$'; then
  DB_MODE=docker
  [ -f .env ] && set -a && . ./.env && set +a
  DB_NAME="${DB_NAME:-gestock_it}"

  # Opérations faites en root DANS le conteneur (création de bases temporaires de contrôle)
  _in_db() { docker compose exec -T db sh -c "MYSQL_PWD=\"\$MARIADB_ROOT_PASSWORD\" exec $1"; }
  db_dump() { _in_db "mariadb-dump -uroot --single-transaction --routines --triggers --events --hex-blob --default-character-set=utf8mb4 $DB_NAME"; }
  db_sql()  { local base="$1"; shift; local q=""; for a in "$@"; do q="$q '${a//\'/\'\\\'\'}'"; done; _in_db "mariadb -uroot --default-character-set=utf8mb4 $base $q"; }
  db_load() { _in_db "mariadb -uroot --default-character-set=utf8mb4 $1"; }
else
  DB_MODE=local
  URL="${DATABASE_URL:-$(grep -E '^DATABASE_URL=' backend/.env 2>/dev/null | cut -d= -f2- || true)}"
  if [[ ! "$URL" =~ ^mysql://([^:]+):([^@]*)@([^:/]+):?([0-9]*)/([^?]+) ]]; then
    echo "✖ DATABASE_URL introuvable ou invalide (attendu : mysql://utilisateur:motdepasse@hote:port/base)" >&2
    exit 1
  fi
  DB_USER="${BASH_REMATCH[1]}"; export MYSQL_PWD="${BASH_REMATCH[2]}"
  DB_HOST="${BASH_REMATCH[3]}"; DB_PORT="${BASH_REMATCH[4]:-3306}"; DB_NAME="${BASH_REMATCH[5]}"
  if [ -z "${MYSQL_BIN:-}" ] && [ -d /c/xampp/mysql/bin ]; then MYSQL_BIN=/c/xampp/mysql/bin; fi
  _bin() { if [ -n "${MYSQL_BIN:-}" ]; then echo "$MYSQL_BIN/$1"; else echo "$1"; fi; }
  _conn=(-u"$DB_USER" -h"$DB_HOST" -P"$DB_PORT" --default-character-set=utf8mb4)

  db_dump() { "$(_bin mysqldump)" "${_conn[@]}" --single-transaction --routines --triggers --events --hex-blob "$DB_NAME"; }
  db_sql()  { local base="$1"; shift; "$(_bin mysql)" "${_conn[@]}" "$base" "$@"; }
  db_load() { "$(_bin mysql)" "${_conn[@]}" "$1"; }
fi
