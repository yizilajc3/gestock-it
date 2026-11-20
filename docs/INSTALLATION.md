# Installation en production (Docker)

GESTOCK IT est livré sous forme de trois conteneurs orchestrés par Docker Compose :

| Service | Image | Rôle |
|---|---|---|
| `db` | `mariadb:10.11` | Base de données (volume `dbdata`) : UTF-8, dates en UTC, mode SQL strict |
| `backend` | construite depuis `backend/` | API Node.js ; applique les migrations et les données de référence à chaque démarrage |
| `frontend` | construite depuis `frontend/` | nginx : sert l'interface et relaie `/api` vers l'API |

Seul nginx est exposé au réseau (port `FRONTEND_PORT`). L'API n'a pas de port publié. MariaDB n'est publié que sur `127.0.0.1:3307` du serveur (port `DB_PORT`), pour les sauvegardes et l'administration.

> Installation sous Windows **sans Docker**, avec le MariaDB de XAMPP : voir [BASE-DE-DONNEES.md](BASE-DE-DONNEES.md#installation-de-la-base-xampp)
> pour la base, puis lancer l'API (`npm run build && npm start` dans `backend/`) et servir `frontend/dist` par un serveur web
> qui relaie `/api` vers le port 4000.

## 1. Prérequis

- Un serveur Linux (ou Windows avec Docker Desktop) avec 2 Go de RAM et 10 Go de disque libres.
- Docker Engine 24 ou plus récent, avec le plugin Compose v2 (`docker compose version`).
- Pour un accès HTTPS (recommandé), un reverse proxy ou un certificat ; voir le §6.

## 2. Configuration

```bash
git clone <dépôt> /opt/gestock-it && cd /opt/gestock-it
cp .env.example .env
```

Éditez `.env` et remplacez **toutes** les valeurs d'exemple :

| Variable | Valeur |
|---|---|
| `DB_PASSWORD`, `DB_ROOT_PASSWORD` | deux mots de passe forts **sans caractères spéciaux d'URL** (`openssl rand -hex 24`) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SETTINGS_ENCRYPTION_KEY` | trois valeurs **différentes** de 48 caractères aléatoires (`openssl rand -base64 48`) |
| `PUBLIC_URL` | adresse tapée par les utilisateurs, ex. `https://stock.mon-organisation.cd` |
| `FRONTEND_PORT` | port publié par nginx (8080 par défaut) |
| `COOKIE_SECURE` | `true` en HTTPS ; `false` **uniquement** pour un accès HTTP sur le réseau interne |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | premier compte Super Administrateur (mot de passe provisoire : 10 caractères minimum, une majuscule, une minuscule, un chiffre) |

> `SETTINGS_ENCRYPTION_KEY` chiffre le mot de passe SMTP enregistré en base. Si vous la changez plus tard, il faudra ressaisir la configuration email.
>
> Avec `COOKIE_SECURE=true` en HTTP (hors `localhost`), le navigateur refuse le cookie de session : la connexion semble fonctionner, puis la session est perdue au rechargement de la page.

Protégez le fichier : `chmod 600 .env`. Il n'est jamais versionné.

## 3. Démarrage

```bash
docker compose --profile full up -d --build
docker compose ps                       # les 3 services doivent être « healthy » / « running »
docker compose logs backend | tail -20
```

Au premier démarrage, le journal de l'API affiche :

```
All migrations have been successfully applied.
✔ 3 rôles, 34 permissions, règles d'alerte et paramètres
✔ Premier Super Administrateur ... créé (mot de passe à changer à la première connexion)
✅ API GESTOCK IT démarrée ... (production)
[TÂCHES] 4 tâche(s) planifiée(s) : STOCK_FAIBLE, RUPTURE, FORTE_CONSOMMATION, RAPPORT_PERIODIQUE
```

Le Super Administrateur n'est créé que si aucun n'existe. Un compte renommé ou supprimé par la suite n'est jamais recréé. Aucune donnée de démonstration n'est chargée en production.

Vérification :

```bash
curl -s http://localhost:8080/api/health
# {"success":true,"application":"GESTOCK IT","api":"ok","database":"ok",...}
```

## 4. Premiers pas après l'installation

1. Ouvrir `PUBLIC_URL` et se connecter avec `SUPERADMIN_EMAIL` ; choisir un mot de passe définitif.
2. **Administration › Paramètres généraux** : nom, adresse et téléphone de l'organisation (imprimés sur les bons et rapports), fuseau horaire, durée d'inactivité.
3. **Administration › Configuration email** : serveur SMTP, expéditeur, destinataires des alertes, puis « Envoyer un email de test ».
4. **Organisation** : départements, directions, unités, services, puis bénéficiaires.
5. **Référentiels** : catégories, unités de mesure, marques, fournisseurs, emplacements.
6. **Articles** : fiches avec stock initial et seuils.
7. **Administration › Utilisateurs** : comptes GESMAT et Administrateur (mot de passe provisoire à changer à la première connexion).
8. Planifier les sauvegardes (§7).

## 5. Mise à jour

```bash
./scripts/backup.sh                            # toujours sauvegarder avant
git pull
docker compose --profile full up -d --build    # migrations appliquées automatiquement
docker image prune -f
```

## 6. HTTPS

La solution la plus simple est un reverse proxy devant nginx, par exemple Caddy (certificat automatique) :

```
stock.mon-organisation.cd {
    reverse_proxy 127.0.0.1:8080
}
```

Dans ce cas, mettez `FRONTEND_PORT=127.0.0.1:8080` pour que seul le proxy joigne l'application, puis `PUBLIC_URL=https://stock.mon-organisation.cd` et `COOKIE_SECURE=true`.

## 7. Sauvegardes

Voir [SECURITE.md §4](SECURITE.md#4-sauvegarde-et-restauration). En résumé :

```cron
30 2 * * * cd /opt/gestock-it && ./scripts/backup.sh >> backups/backup.log 2>&1
```

Vérifiez une sauvegarde chaque mois avec `./scripts/restore.sh <fichier.sql> --verify`, et copiez le dossier `backups/` hors du serveur.

## 8. Exploitation

| Besoin | Commande |
|---|---|
| Journaux de l'API | `docker compose logs -f backend` |
| Redémarrer | `docker compose --profile full restart` |
| Arrêter (données conservées) | `docker compose --profile full down` |
| Console SQL | `docker compose exec db sh -c 'mariadb -uroot -p"$MARIADB_ROOT_PASSWORD" gestock_it'` |
| Contrôle d'intégrité des stocks | dans la console SQL : `SELECT * FROM v_stock_state WHERE ecart <> 0;` (aucune ligne attendue), ou écran État du stock |
| Créer un Super Administrateur de secours (si plus aucun accès) | `docker compose exec -e SUPERADMIN_EMAIL=secours@... -e SUPERADMIN_PASSWORD='Provisoire2026' backend npx tsx prisma/create-super-admin.ts` (adresse **nouvelle** : un compte existant n'est jamais modifié) |

> ⚠ `docker compose down -v` supprime les volumes, donc **la base et les pièces justificatives**. Ne l'utilisez jamais en production.

## 9. Dépannage

| Symptôme | Cause probable |
|---|---|
| L'API redémarre en boucle, « Configuration invalide » dans les journaux | Variable manquante ou trop courte dans `.env` (secrets ≥ 32 caractères) |
| Connexion acceptée mais session perdue au rechargement | `COOKIE_SECURE=true` avec un accès HTTP : passer en HTTPS (ou `false` en réseau interne) |
| Erreur CORS dans le navigateur | `PUBLIC_URL` différent de l'adresse réellement utilisée |
| Les emails ne partent pas | Configuration SMTP : bouton « Envoyer un email de test » ; vérifier `MAIL_TRANSPORT=smtp` |
| « Super Administrateur déjà présent » mais mot de passe perdu | Un autre Super Administrateur peut réinitialiser le mot de passe ; sinon voir §8 |
