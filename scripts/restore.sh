#!/usr/bin/env bash
# =====================================================================
# GESTOCK IT - Restauration d'une sauvegarde
#
#   ./scripts/restore.sh backups/gestock_20261120_020000.dump --verify
#       Restaure dans une base TEMPORAIRE, compare le nombre de lignes avec la
#       base actuelle puis supprime la base temporaire. Aucune donnée touchée.
#
#   ./scripts/restore.sh backups/gestock_20261120_020000.dump
#       REMPLACE la base actuelle par la sauvegarde (confirmation demandée,
#       ou --yes pour un usage automatisé). Une sauvegarde de sécurité de la
#       base actuelle est faite juste avant.
# =====================================================================
set -euo pipefail
# Git Bash (Windows) : ne pas convertir les chemins des conteneurs (/app...)
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

FILE="${1:-}"
MODE="${2:-}"
[ -f .env ] && set -a && . ./.env && set +a
DB_USER="${POSTGRES_USER:-gestock}"
DB_NAME="${POSTGRES_DB:-gestock_it}"

if [ -z "$FILE" ] || [ ! -f "$FILE" ]; then
  echo "Usage : $0 <fichier.dump> [--verify | --yes]" >&2
  exit 1
fi

# Vérification d'intégrité si l'empreinte est disponible
SUMS="${FILE%.dump}.sha256"
if [ -f "$SUMS" ]; then
  ( cd "$(dirname "$FILE")" && grep "$(basename "$FILE")" "$(basename "$SUMS")" | sha256sum -c - ) || { echo "✖ Empreinte SHA-256 invalide" >&2; exit 1; }
fi

psql() { docker compose exec -T db psql -U "$DB_USER" -v ON_ERROR_STOP=1 "$@"; }
counts() {
  psql -d "$1" -tA -c "SELECT 'articles=' || (SELECT count(*) FROM articles) || ' mouvements=' || (SELECT count(*) FROM stock_movements) || ' lignes=' || (SELECT count(*) FROM stock_movement_items) || ' audit=' || (SELECT count(*) FROM audit_logs) || ' utilisateurs=' || (SELECT count(*) FROM users)"
}

if [ "$MODE" = "--verify" ]; then
  CHECK_DB="${DB_NAME}_verification_$$"
  echo "▶ Restauration de contrôle dans « $CHECK_DB »..."
  psql -d postgres -c "CREATE DATABASE \"$CHECK_DB\"" > /dev/null
  trap 'psql -d postgres -c "DROP DATABASE IF EXISTS \"$CHECK_DB\"" > /dev/null' EXIT
  docker compose exec -T db pg_restore -U "$DB_USER" -d "$CHECK_DB" --no-owner --exit-on-error < "$FILE"
  echo "  Sauvegarde : $(counts "$CHECK_DB")"
  echo "  Base live  : $(counts "$DB_NAME")"
  INTEGRITY="$(psql -d "$CHECK_DB" -tA -c "SELECT count(*) FROM v_stock_state WHERE ecart <> 0")"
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
if docker compose ps --status running --services 2>/dev/null | grep -q '^backend$'; then
  RUNNING_BACKEND=1
  docker compose stop backend > /dev/null
fi

echo "▶ Restauration..."
psql -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid()" > /dev/null
psql -d postgres -c "DROP DATABASE \"$DB_NAME\"" > /dev/null
psql -d postgres -c "CREATE DATABASE \"$DB_NAME\"" > /dev/null
docker compose exec -T db pg_restore -U "$DB_USER" -d "$DB_NAME" --no-owner --exit-on-error < "$FILE"

UPLOADS="${FILE%.dump}_uploads.tar.gz"
if [ -f "$UPLOADS" ]; then
  if [ "$RUNNING_BACKEND" = "1" ]; then
    docker compose start backend > /dev/null
    docker compose exec -T backend sh -c 'rm -rf /app/uploads/* && tar -xzf - -C /app' < "$UPLOADS"
  else
    tar -xzf "$UPLOADS" -C backend
  fi
elif [ "$RUNNING_BACKEND" = "1" ]; then
  docker compose start backend > /dev/null
fi

echo "✔ Restauration terminée : $(counts "$DB_NAME")"
