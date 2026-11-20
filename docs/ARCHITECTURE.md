# Architecture de GESTOCK IT

## Vue d'ensemble

```
Navigateur ──► nginx (frontend, port 8080) ──/api──► Express (port 4000) ──► MariaDB (3306)
              React SPA (fichiers statiques)          API REST + RBAC          via Prisma
                                                      node-cron (alertes)
                                                      Nodemailer (emails)
```

En développement, le serveur Vite (5173) joue le rôle de nginx et redirige `/api` vers Express.

## Arborescence

```
gestok-it/
├── docker-compose.yml          # déploiement : MariaDB + API + nginx (profil "full")
├── .env.example                # variables Docker Compose
├── scripts/                    # sauvegarde / restauration MariaDB (.sh et .ps1, XAMPP ou Docker)
├── docs/                       # documentation technique et utilisateur
├── backend/
│   ├── Dockerfile, docker-entrypoint.sh   # migrations + données de référence au démarrage
│   ├── .env.example
│   ├── prisma/
│   │   ├── schema.prisma       # modèle relationnel (27 tables)
│   │   ├── migrations/         # migrations Prisma + SQL d'intégrité (triggers, CHECK, vue)
│   │   ├── seed.ts, seed/      # référence, Super Admin, démonstration
│   │   └── create-super-admin.ts
│   ├── src/
│   │   ├── server.ts           # démarrage HTTP + arrêt propre
│   │   ├── app.ts              # helmet, CORS, rate-limit, routes, erreurs
│   │   ├── config/             # env.ts (validation Zod), prisma.ts (client unique)
│   │   ├── middlewares/        # erreurs ; auth, RBAC, audit, upload (phases 3+)
│   │   ├── modules/            # un dossier par domaine métier :
│   │   │                       #   <module>.routes.ts / .controller.ts / .service.ts / .schema.ts
│   │   ├── routes/             # montage des modules sous /api
│   │   ├── jobs/               # tâches node-cron (phase 11)
│   │   └── utils/              # AppError...
│   └── tests/                  # Vitest + Supertest
└── frontend/
    ├── Dockerfile, nginx.conf, security-headers.conf
    ├── components.json         # configuration shadcn/ui
    └── src/
        ├── main.tsx            # thème, tooltips, toasts, routeur
        ├── App.tsx             # routes
        ├── index.css           # thème Tailwind (couleurs GESTOCK IT, clair/sombre)
        ├── config/navigation.ts# menu latéral (cahier des charges §15)
        ├── components/
        │   ├── ui/             # composants shadcn/ui
        │   ├── layout/         # AppLayout, SidebarNav, Topbar, GlobalSearch
        │   └── theme/          # ThemeProvider (clair / sombre / système)
        ├── hooks/
        ├── lib/                # api.ts (Axios), utils.ts
        └── pages/              # un écran par module
```

## Principes retenus

1. **Le backend est la seule source de vérité.** Les quantités affichées par React ne sont
   jamais réutilisées : chaque mouvement est recalculé et vérifié côté serveur, dans une
   transaction MariaDB (InnoDB) avec verrouillage des lignes d'articles (`SELECT ... FOR UPDATE`).
2. **RBAC appliqué dans l'API.** Chaque route déclare la permission requise. Le frontend masque
   les actions interdites uniquement pour le confort ; l'API refuse toujours (403).
3. **Mouvements immuables.** Un mouvement validé ne se supprime pas : il est annulé ou
   régularisé, et chaque opération écrit une ligne dans `audit_logs`.
4. **Architecture par modules** (routes → contrôleur → service → Prisma) avec validation Zod
   des entrées.
5. **Erreurs homogènes** : `{ success, code, message, details }` en français ; aucun détail
   interne n'est exposé en production.
6. **Configuration validée au démarrage** : l'API refuse de démarrer si une variable
   d'environnement est absente ou invalide (secrets JWT de moins de 32 caractères par exemple).

## Sécurité déjà en place (phase 1)

- `helmet` (en-têtes HTTP), `x-powered-by` désactivé
- CORS restreint à l'origine configurée, avec cookies
- Limitation de débit globale sur `/api` (300 requêtes/min/IP)
- Taille des corps de requête limitée à 1 Mo
- `trust proxy` activé pour journaliser l'IP réelle derrière nginx
- Conteneur backend exécuté avec un utilisateur non-root

## Phases

| # | Phase | État |
|---|---|---|
| 1 | Architecture du projet | ✅ |
| 2 | Schéma de base et migrations Prisma (PostgreSQL, puis migré vers MariaDB) | ✅ |
| 3 | Authentification et rôles | ✅ |
| 4 | Organisation administrative | ✅ |
| 5 | Gestion des articles | ✅ |
| 6 | Gestion des entrées | ✅ |
| 7 | Gestion des sorties | ✅ |
| 8 | Calcul et état du stock | ✅ |
| 9 | Tableau de bord | ✅ |
| 10 | Statistiques de consommation | ✅ |
| 11 | Alertes automatiques et emails | ✅ |
| 12 | Journal d'audit | ✅ |
| 13 | Rapports PDF et Excel | ✅ |
| 14 | Tests et sécurisation | ✅ |
| 15 | Déploiement avec Docker | ✅ |
