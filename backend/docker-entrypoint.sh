#!/bin/sh
# Démarrage du conteneur API : migrations, données de référence, puis serveur.
set -e

echo "▶ Application des migrations..."
npx prisma migrate deploy

if [ "${SEED_ON_START:-true}" = "true" ]; then
  echo "▶ Données de référence (rôles, permissions, paramètres)..."
  npx tsx prisma/seed.ts --startup
fi

echo "▶ Démarrage de l'API GESTOCK IT"
exec node dist/server.js
