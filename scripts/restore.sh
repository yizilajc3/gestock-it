#!/usr/bin/env bash
# =====================================================================
# GESTOCK IT - Restauration d'une sauvegarde (MariaDB)
#
#   ./scripts/restore.sh backups/gestock_20261120_020000.sql --verify
#       Restaure dans une base TEMPORAIRE, compare le nombre de lignes avec la
#       base actuelle, contrôle la cohérence des stocks, puis supprime la base
#       temporaire. Aucune donnée touchée.
#
#   ./scripts/restore.sh backups/gestock_20261120_020000.sql
#       REMPLACE la base actuelle par la sauvegarde (confirmation demandée,
#       ou --yes pour un usage automatisé). Une sauvegarde de sécurité de la
#       base actuelle est faite juste avant.
#
# Mode Docker ou local (XAMPP) détecté automatiquement, comme backup.sh.
# =====================================================================
set -euo pipefail
# Git Bash (Windows) : ne pas convertir les chemins des conteneurs (/app...)
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

FILE="${1:-}"
MODE="${2:-}"
if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage : $0 <fichier.sql> [--verify | --yes]" >&2
  exit 1
fi
. ./scripts/lib-db.sh

# Vérification d'intégrité si l'empreinte est disponible
SUMS="${FILE%.sql}.sha256"
if [ -f "$SUMS" ]; then
  ( cd "$(dirname "$FILE")" && grep "$(basename "$FILE")" "$(basename "$SUMS")" | sha256sum -c - ) || { echo "✖ Empreinte SHA-256 invalide" >&2; exit 1; }
fi

counts() {
  db_sql "$1" -N -e "SELECT CONCAT('articles=', (SELECT COUNT(*) FROM articles), ' mouvements=', (SELECT COUNT(*) FROM stock_movements), ' lignes=', (SELECT COUNT(*) FROM stock_movement_items), ' audit=', (SELECT COUNT(*) FROM audit_logs), ' utilisateurs=', (SELECT COUNT(*) FROM users))"
}

if [ "$MODE" = "--verify" ]; then
  CHECK_DB="${DB_NAME}_verification_$$"
  echo "▶ Restauration de contrôle dans « $CHECK_DB » (mode $DB_MODE)..."
  db_sql "$DB_NAME" -e "CREATE DATABASE \`$CHECK_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  trap 'db_sql "$DB_NAME" -e "DROP DATABASE IF EXISTS \`$CHECK_DB\`"' EXIT
  db_load "$CHECK_DB" < "$FILE"
  echo "  Sauvegarde : $(counts "$CHECK_DB")"
  echo "  Base live  : $(counts "$DB_NAME")"
  INTEGRITY="$(db_sql "$CHECK_DB" -N -e "SELECT COUNT(*) FROM v_stock_state WHERE ecart <> 0")"
  TRIGGERS="$(db_sql "$CHECK_DB" -N -e "SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()")"
  echo "  Déclencheurs d'intégrité restaurés : $TRIGGERS"
  [ "$INTEGRITY" = "0" ] && echo "✔ Sauvegarde valide : stocks cohérents avec l'historique des mouvements" || { echo "✖ $INTEGRITY écart(s) de stock dans la sauvegarde" >&2; exit 1; }
  exit 0
fi

if [ "$MODE" != "--yes" ]; then
  echo "⚠ La base « $DB_NAME » va être REMPLACÉE par $FILE."
  read -r -p "Tapez RESTAURER pour confirmer : " ANSWER
  [ "$ANSWER" = "RESTAURER" ] || { echo "Annulé."; exit 1; }
fi

echo "▶ Sauvegarde de sécurité de la base actuelle..."
BACKUP_DIR=./backups/avant-restauration ./scripts/backup.sh > /dev/null

RUNNING_BACKEND=0
if [ "$DB_MODE" = docker ] && docker compose ps --status running --services 2>/dev/null | grep -q '^backend$'; then
  RUNNING_BACKEND=1
  docker compose stop backend > /dev/null
fi

echo "▶ Restauration..."
db_sql "$DB_NAME" -e "DROP DATABASE \`$DB_NAME\`; CREATE DATABASE \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
db_load "$DB_NAME" < "$FILE"

UPLOADS="${FILE%.sql}_uploads.tar.gz"
if [ "$RUNNING_BACKEND" = "1" ]; then
  docker compose start backend > /dev/null
  if [ -f "$UPLOADS" ]; then
    docker compose exec -T -u root backend sh -c 'rm -rf /app/uploads/* && tar -xzf - -C /app && chown -R app:app /app/uploads' < "$UPLOADS"
  fi
elif [ -f "$UPLOADS" ]; then
  tar -xzf "$UPLOADS" -C backend
fi

echo "✔ Restauration terminée : $(counts "$DB_NAME")"
