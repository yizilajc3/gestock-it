#!/usr/bin/env bash
# =====================================================================
# GESTOCK IT - Sauvegarde de la base MariaDB et des pièces jointes
#
#   ./scripts/backup.sh                 sauvegarde dans ./backups
#   BACKUP_DIR=/srv/sauvegardes RETENTION_DAYS=60 ./scripts/backup.sh
#
# Deux modes, détectés automatiquement :
#   - Docker : conteneur « db » en service (docker compose --profile full)
#   - Local  : MariaDB de XAMPP (ou tout MySQL local) ; connexion lue dans
#              DATABASE_URL (backend/.env) ; outils dans MYSQL_BIN
#              (C:/xampp/mysql/bin par défaut s'il existe)
#
# Produit :
#   gestock_AAAAMMJJ_HHMMSS.sql               base complète (structure, données,
#                                             triggers, fonctions, vue)
#   gestock_AAAAMMJJ_HHMMSS_uploads.tar.gz    pièces justificatives
#   + empreintes SHA-256 (.sha256)
# Les sauvegardes de plus de RETENTION_DAYS jours (30 par défaut) sont supprimées.
# À planifier chaque nuit (cron, Planificateur de tâches Windows).
# =====================================================================
set -euo pipefail
# Git Bash (Windows) : ne pas convertir les chemins des conteneurs (/app...)
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
. ./scripts/lib-db.sh

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d_%H%M%S)"
BASE="$BACKUP_DIR/gestock_$STAMP"
mkdir -p "$BACKUP_DIR"

echo "▶ Sauvegarde de la base « $DB_NAME » (mode $DB_MODE)..."
# --single-transaction : instantané cohérent sans bloquer l'application
db_dump > "$BASE.sql"

# Contrôle : un dump complet se termine par « Dump completed »
if ! tail -n 1 "$BASE.sql" | grep -q "Dump completed"; then
  echo "✖ Sauvegarde incomplète : $BASE.sql" >&2
  exit 1
fi

# Pièces justificatives : volume Docker (déploiement) ou dossier local (développement)
if [ "$DB_MODE" = docker ] && docker compose ps --status running --services 2>/dev/null | grep -q '^backend$'; then
  docker compose exec -T backend tar -czf - -C /app uploads > "$BASE"_uploads.tar.gz
elif [ -d backend/uploads ]; then
  tar -czf "$BASE"_uploads.tar.gz -C backend uploads
fi

( cd "$BACKUP_DIR" && sha256sum "$(basename "$BASE")"* > "$(basename "$BASE").sha256" )
find "$BACKUP_DIR" -name 'gestock_*' -type f -mtime +"$RETENTION_DAYS" -print -delete | sed 's/^/  supprimé (ancien) : /'

echo "✔ Sauvegarde terminée :"
du -h "$BASE"* | sed "s/^/  /"
