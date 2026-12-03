# Sécurité, tests et sauvegardes

## 1. Mesures de sécurité en place

| Domaine | Mesure |
|---|---|
| Mots de passe | Argon2id ; politique 10 caractères, majuscule, minuscule, chiffre (identique côté API et interface) ; changement imposé à la première connexion |
| Connexion | Limitation de débit sur `/auth/login` ; blocage progressif après 5 échecs (1, 2, 4, 8 puis 15 min au plus), appliqué aussi aux emails inconnus : mêmes réponses que le compte existe ou non (pas d'énumération des comptes) ; « mot de passe oublié » répond immédiatement, l'email part en arrière-plan (aucun indice par le temps de réponse) |
| Sessions | Jeton d'accès JWT de 15 min gardé en mémoire (jamais dans `localStorage`) ; jeton de rafraîchissement en cookie `httpOnly`, `SameSite=Strict`, limité à `/api/auth`, stocké haché, à rotation avec détection de réutilisation, attribut `Secure` en production (`COOKIE_SECURE`) ; déconnexion après 30 min d'inactivité |
| Autorisations | Contrôle **côté API** de chaque route d'écriture (`requirePermission`) ; le rôle ADMIN est strictement en lecture seule ; l'interface masque les actions mais ne fait jamais foi |
| Entrées | Validation Zod de tous les corps et paramètres ; requêtes Prisma paramétrées (pas d'injection SQL) ; corps JSON limité à 1 Mo (413 au-delà) ; JSON malformé → 400 |
| Fichiers | Type vérifié par les octets magiques (PDF, JPEG, PNG) et non par l'extension ; taille limitée ; noms aléatoires ; servis uniquement après authentification, selon le budget du bon (une pièce non rattachée n'est lisible que par son déposant) ; import Excel : archive décompressée avec un plafond de 50 Mo avant lecture (protection contre les « bombes ZIP ») |
| Intégrité | Déclencheurs MariaDB : soldes calculés en base sous verrou, mouvements et journal d'audit non modifiables, stock initial figé ; vue de contrôle `v_stock_state` |
| Erreurs | Aucune pile ni message interne renvoyé au client (code + message en français) |
| En-têtes HTTP | API : Helmet. Interface (nginx) : CSP stricte `script-src 'self'` (le script de thème est un fichier, plus aucun script en ligne), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `server_tokens off` |
| Secrets | Fichiers `.env` jamais versionnés ; mot de passe SMTP chiffré en base (AES-256-GCM) ; secrets masqués dans le journal d'audit |

## 2. Tests automatisés

```bash
cd backend && npm test      # 245 tests (API + base MariaDB de test)
cd frontend && npm test     # 11 tests (logique pure de l'interface)
```

`backend/tests/security.test.ts` **parcourt automatiquement toutes les routes d'écriture** de l'application (65 au moment de la Phase 14) et vérifie :

- qu'un compte **ADMIN** reçoit 403 sur chacune d'elles (seules exceptions : connexion, déconnexion, changement de son propre mot de passe, lecture de ses notifications) ;
- qu'un compte **GESMAT** reçoit 403 sur les routes d'administration (utilisateurs, rôles, paramètres) ;
- les en-têtes de sécurité, le rejet d'un JSON malformé ou trop volumineux, l'absence de fuite d'erreur interne, la neutralité des recherches face à des tentatives d'injection SQL et le rejet d'un jeton falsifié.

Une nouvelle route ajoutée sans contrôle de permission fait donc échouer la suite.

## 3. Audit des dépendances (`npm audit --omit=dev`)

- **Interface** : 0 vulnérabilité.
- **API** : 4 alertes « high » qui concernent **uniquement l'outillage de configuration de la CLI Prisma** (`@prisma/config` → `effect`, `deepmerge-ts`). Ce code ne s'exécute qu'au moment des commandes `prisma migrate` / `generate`, avec des fichiers de configuration du projet ; il ne reçoit jamais de données d'utilisateurs. La correction impose Prisma 7 (changement majeur). **Risque accepté**, à réévaluer lors de la montée de version de Prisma.
- La dépendance `uuid` d'ExcelJS est forcée en version corrigée (`overrides` dans `backend/package.json`).

## 4. Sauvegarde et restauration

### Sauvegardes automatiques (dans l'application)

L'API fait elle-même une sauvegarde chaque jour (**Administration > Paramètres > Sauvegardes**, Super Administrateur) :

- heure et durée de conservation réglables (02:30 et 30 jours par défaut) ; si le serveur était éteint à l'heure prévue, la sauvegarde est faite dès son redémarrage (une tentative par jour) ;
- mêmes fichiers que les scripts ci-dessous (`gestock_AAAAMMJJ_HHMMSS.sql`, pièces justificatives, `.sha256`), dans le dossier `BACKUP_DIR` (par défaut `backups/` à la racine du projet ; `./backups` de l'hôte en Docker, variable `BACKUP_HOST_DIR`) ;
- bouton « Sauvegarder maintenant », historique des 30 dernières, alerte si aucune sauvegarde réussie depuis 48 h ; un échec est notifié aux administrateurs et tracé dans le journal d'audit ;
- outil d'export : `MYSQLDUMP_PATH` si défini, sinon `C:\xampp\mysql\bin\mysqldump.exe`, sinon `mariadb-dump` (installé dans l'image Docker). Le compte de `DATABASE_URL` doit pouvoir lire les triggers et les fonctions.

Les fichiers ne sont jamais téléchargeables depuis l'application (ils contiennent les empreintes des mots de passe) : copiez le dossier hors du serveur et vérifiez-les avec `restore --verify` ci-dessous. Les scripts restent utiles pour une sauvegarde ponctuelle ou une restauration.

Les scripts sont dans `scripts/`, en version Bash (Linux, Git Bash) et PowerShell (Windows).
Ils détectent le mode automatiquement :

- **Docker** : conteneur `db` en service (opérations faites en root dans le conteneur) ;
- **local / XAMPP** : connexion lue dans `DATABASE_URL` (`backend/.env`), outils `mysqldump` et
  `mysql` de `C:\xampp\mysql\bin` (ou du dossier indiqué par la variable `MYSQL_BIN`).

### Sauvegarder

```bash
./scripts/backup.sh                                    # vers ./backups
BACKUP_DIR=/srv/sauvegardes RETENTION_DAYS=60 ./scripts/backup.sh
```

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1 -BackupDir D:\Sauvegardes -RetentionDays 60
```

Chaque sauvegarde produit :

- `gestock_AAAAMMJJ_HHMMSS.sql` : la base complète (`mysqldump --single-transaction` : instantané cohérent sans arrêt ; structure, données, triggers, fonction, procédure et vue ; fin du fichier contrôlée) ;
- `..._uploads.tar.gz` : les pièces justificatives ;
- `.sha256` : les empreintes de contrôle.

Les fichiers plus anciens que la rétention (30 jours par défaut) sont supprimés.

Planification conseillée : chaque nuit, avec une copie du dossier de sauvegarde **hors du serveur**.

```cron
# crontab -e (Linux)
30 2 * * * cd /opt/gestock-it && ./scripts/backup.sh >> backups/backup.log 2>&1
```

### Vérifier une sauvegarde (sans risque)

```bash
./scripts/restore.sh backups/gestock_20261120_023000.sql --verify
```

```powershell
.\scripts\restore.ps1 -File .\backups\gestock_20261120_023000.sql -Verify
```

La sauvegarde est restaurée dans une base **temporaire**. Le script compare le nombre d'articles, de mouvements, de lignes d'audit et d'utilisateurs avec la base en service, et contrôle que tous les stocks concordent avec l'historique des mouvements. La base temporaire est ensuite supprimée. À faire au moins une fois par mois.

### Restaurer (remplace la base)

```bash
./scripts/restore.sh backups/gestock_20261120_023000.sql
```

Le script :

1. demande de taper `RESTAURER` (`--yes` / `-Force` pour l'automatiser) ;
2. fait une sauvegarde de sécurité de la base actuelle dans `backups/avant-restauration` ;
3. arrête l'API, remplace la base et les pièces justificatives, puis redémarre l'API.
