# GESTOCK IT

Application web de gestion de stock informatique : articles, entrées, sorties, bénéficiaires,
alertes, rapports et audit, avec contrôle d'accès par rôles (Super Administrateur, Administrateur
en lecture seule, Gestionnaire des matériels - GESMAT).

> **Version 1.0 - les 15 phases sont terminées.** Mise en service : [installation en production](docs/INSTALLATION.md) · [guide utilisateur](docs/GUIDE-UTILISATEUR.md) ([version Word](docs/Guide-utilisateur.docx)).
> Documentation technique : [architecture](docs/ARCHITECTURE.md), [base de données](docs/BASE-DE-DONNEES.md), [authentification](docs/AUTHENTIFICATION.md), [organisation](docs/ORGANISATION.md), [articles](docs/ARTICLES.md), [mouvements](docs/MOUVEMENTS.md), [tableau de bord](docs/TABLEAU-DE-BORD.md), [alertes](docs/ALERTES.md), [audit](docs/AUDIT.md), [rapports](docs/RAPPORTS.md), [sécurité et sauvegardes](docs/SECURITE.md).

## Stack

| Couche | Technologies |
|---|---|
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 4, shadcn/ui, Lucide, Recharts, React Router, Axios, React Hook Form, Zod |
| Backend | Node.js, Express 5, TypeScript, Zod, JWT, Argon2, Nodemailer, node-cron, Multer |
| Données | MariaDB 10.11 (XAMPP en développement, Docker en production), Prisma ORM 6 |
| Déploiement | Docker, Docker Compose, nginx |

## Prérequis

- Node.js 20 ou plus récent (testé avec Node 24)
- XAMPP (module **MySQL**, c'est-à-dire MariaDB 10.11) pour la base de développement
- Docker Desktop, uniquement pour le déploiement complet

## Installation (développement)

```bash
# 1. Variables d'environnement
cp backend/.env.example backend/.env

# 2. Base de données : démarrer « MySQL » dans le panneau XAMPP, puis créer
#    les bases et le compte (une seule fois) : voir docs/BASE-DE-DONNEES.md

# 3. Backend
cd backend
npm install
npm approve-scripts @prisma/client @prisma/engines prisma argon2 esbuild   # npm >= 11 uniquement
npx prisma migrate deploy   # crée les tables, triggers et la vue d'état de stock
npm run seed                # rôles, permissions, Super Admin + données de démonstration
npm run dev                 # http://localhost:4000/api

# 4. Frontend (dans un autre terminal)
cd frontend
npm install
npm run dev            # http://localhost:5173
```

## Lancement en une seule commande

Une fois l'installation faite (étapes 1 à 3 ci-dessus), plus besoin de deux terminaux :

| Usage | Commande (à la racine du projet) | Adresse |
|---|---|---|
| **Développement** | double-clic sur `demarrer.bat`, ou `npm run dev` | http://localhost:5173 (ouverte automatiquement) |
| **Production / poste de travail** | `npm run build` (une fois, après chaque mise à jour), puis `npm start` | http://localhost:4000 |
| **Poste de travail avec XAMPP** | double-clic sur `lancer-gestock.bat` | http://localhost:4000 (ouverte automatiquement) |

- `lancer-gestock.bat` démarre MySQL et Apache de XAMPP (`C:\xampp`) s'ils ne tournent pas, compile
  l'application la première fois, lance `npm start` dans une fenêtre réduite « GESTOCK IT - serveur »
  (la fermer arrête l'application), attend que l'API réponde, puis ouvre le navigateur. Ce qui tourne
  déjà n'est pas relancé. Options : `-Xampp D:\xampp`, `-SansApache`, `-SansNavigateur`.
- **Lancement automatique à l'allumage du PC** (ouverture de session Windows, sans droits administrateur) :
  `powershell -ExecutionPolicy Bypass -File scripts\demarrage-auto.ps1` ; pour le retirer, ajoutez `-Retirer`.
  Après une mise à jour (`git pull`), lancez `npm run build` : le lanceur ne recompile que si `dist` est absent.

- `npm run dev` démarre l'API et l'interface ensemble, avec des journaux préfixés `[api]` et
  `[web]`, et ouvre le navigateur dès que l'API répond. Ctrl+C arrête les deux.
- En production, **un seul serveur** : l'API sert aussi l'interface compilée (`frontend/dist`),
  sur la même adresse. `npm start` applique d'abord les migrations en attente. Pensez à régler
  `APP_URL` (liens des emails) et `CORS_ORIGIN` sur cette adresse dans `backend/.env`.
- `npm run installer` installe les dépendances des deux parties.

> `DATABASE_URL` (`backend/.env`) : `mysql://gestock:gestock_dev_password@127.0.0.1:3306/gestock_it`.
> Les données sont consultables dans phpMyAdmin (http://localhost/phpmyadmin), mais toute
> modification du stock doit passer par l'application : les triggers refusent les écritures
> qui contourneraient les règles (stock négatif, mouvement modifié, audit effacé...).

### Comptes créés par le seed

| Rôle | Email | Mot de passe |
|---|---|---|
| Super Administrateur | `SUPERADMIN_EMAIL` | `SUPERADMIN_PASSWORD` (changement exigé à la 1ʳᵉ connexion) |
| GESMAT (démo) | `gesmat@gestock.local` | `DEMO_PASSWORD` |
| Administrateur (démo) | `admin@gestock.local` | `DEMO_PASSWORD` |

Valeurs définies dans `backend/.env`, **à changer** avant toute mise en service.
En production : `npm run seed:base` (sans données de démonstration).
Détails : [docs/BASE-DE-DONNEES.md](docs/BASE-DE-DONNEES.md).

En développement, Vite redirige `/api` vers `http://localhost:4000`, le frontend n'a donc
besoin d'aucune configuration d'URL.

## Vérifier que tout fonctionne

```bash
curl http://localhost:4000/api/health
# {"success":true,"application":"GESTOCK IT","api":"ok","database":"ok",...}
```

Le tableau de bord affiche l'état réel de l'API et de la base (bouton « Vérifier les services »).

## Tests

```bash
cd backend && npm test        # Vitest + Supertest, base MariaDB dédiée gestock_it_test (créée automatiquement)
cd frontend && npm test       # tests de la logique de l'interface
cd frontend && npm run build  # contrôle des types + build de production
```

## Déploiement complet avec Docker

```bash
cp .env.example .env    # puis remplacer TOUS les secrets
docker compose --profile full up -d --build
# Application : http://localhost:8080 (migrations, données de référence et premier
# Super Administrateur créés automatiquement au démarrage)
```

Procédure complète (HTTPS, mises à jour, exploitation, dépannage) : [docs/INSTALLATION.md](docs/INSTALLATION.md).
Poste Windows avec XAMPP (lancement automatique) : [procédure Word](docs/installation/Installation-nouveau-poste.docx).
Serveur Windows (NSSM + IIS) : [procédure Word](docs/installation/Procedure-installation-Windows-Server.docx) et [script SQL de création complète de la base](docs/installation/gestock_it_creation_base.sql).
Sauvegardes : `./scripts/backup.sh` / `./scripts/restore.sh` (voir [docs/SECURITE.md](docs/SECURITE.md)).

## Scripts utiles (backend)

| Commande | Rôle |
|---|---|
| `npm run dev` | API en mode watch |
| `npm run build` / `npm start` | Compilation / exécution de production |
| `npm test` | Tests |
| `npm run prisma:deploy` | Appliquer les migrations |
| `npm run prisma:studio` | Explorer la base |
| `npm run seed` | Référence + Super Admin + données de démonstration |
| `npm run seed:base` | Référence + Super Admin uniquement (production hors Docker) |
| `npm run create:superadmin` | Créer le premier Super Administrateur |
| `npm run typecheck` | Contrôle des types (code, seed, tests) |
| `npm run db:vider` | Aperçu de la purge : ce qui serait effacé, sans rien modifier |
| `npm run db:vider -- --oui` | **Vide la base en gardant les utilisateurs** (rôles, droits, paramètres et règles d'alerte gardés ; stock, référentiels, historique, journal d'audit et pièces jointes effacés). **Irréversible** : lancez `scripts\backup.ps1` avant |
