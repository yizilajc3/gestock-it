# GESTOCK IT

Application web de gestion de stock informatique : articles, entrées, sorties, bénéficiaires,
alertes, rapports et audit, avec contrôle d'accès par rôles (Super Administrateur, Administrateur
en lecture seule, Gestionnaire des matériels - GESMAT).

> **Version 1.0 - les 15 phases sont terminées.** Mise en service : [installation en production](docs/INSTALLATION.md) · [guide utilisateur](docs/GUIDE-UTILISATEUR.md).
> Documentation technique : [architecture](docs/ARCHITECTURE.md), [base de données](docs/BASE-DE-DONNEES.md), [authentification](docs/AUTHENTIFICATION.md), [organisation](docs/ORGANISATION.md), [articles](docs/ARTICLES.md), [mouvements](docs/MOUVEMENTS.md), [tableau de bord](docs/TABLEAU-DE-BORD.md), [alertes](docs/ALERTES.md), [audit](docs/AUDIT.md), [rapports](docs/RAPPORTS.md), [sécurité et sauvegardes](docs/SECURITE.md).

## Stack

| Couche | Technologies |
|---|---|
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 4, shadcn/ui, Lucide, Recharts, React Router, Axios, React Hook Form, Zod |
| Backend | Node.js, Express 5, TypeScript, Zod, JWT, Argon2, Nodemailer, node-cron, Multer |
| Données | PostgreSQL 16, Prisma ORM 6 |
| Déploiement | Docker, Docker Compose, nginx |

## Prérequis

- Node.js 20 ou plus récent (testé avec Node 24)
- Docker Desktop (pour PostgreSQL et le déploiement)

## Installation (développement)

```bash
# 1. Variables d'environnement
cp .env.example .env
cp backend/.env.example backend/.env

# 2. Base de données PostgreSQL (conteneur Docker)
docker compose up -d db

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

> Le mot de passe PostgreSQL de `.env` (`POSTGRES_PASSWORD`) doit correspondre à celui de
> `DATABASE_URL` dans `backend/.env`.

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

Le tableau de bord affiche l'état réel de l'API et de PostgreSQL (bouton « Vérifier les services »).

## Tests

```bash
cd backend && npm test        # Vitest + Supertest, base dédiée gestock_it_test (créée automatiquement)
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
Sauvegardes : `./scripts/backup.sh` / `./scripts/restore.sh` (voir [docs/SECURITE.md](docs/SECURITE.md)).

## Scripts utiles (backend)

| Commande | Rôle |
|---|---|
| `npm run dev` | API en mode watch |
| `npm run build` / `npm start` | Compilation / exécution de production |
| `npm test` | Tests |
| `npm run prisma:migrate` | Créer / appliquer une migration (dev) |
| `npm run prisma:studio` | Explorer la base |
| `npm run seed` | Référence + Super Admin + données de démonstration |
| `npm run seed:base` | Référence + Super Admin uniquement (production hors Docker) |
| `npm run create:superadmin` | Créer le premier Super Administrateur |
| `npm run db:reset` | Base vide + migrations + seed (**efface tout**, développement) |
| `npm run typecheck` | Contrôle des types (code, seed, tests) |
