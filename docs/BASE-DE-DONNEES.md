# Base de données GESTOCK IT

**MariaDB 10.11** (celui de XAMPP en développement, l'image officielle `mariadb:10.11` avec Docker),
modèle géré par Prisma ([backend/prisma/schema.prisma](../backend/prisma/schema.prisma)).

- Identifiants : UUID `CHAR(36)` générés par Prisma.
- Dates : `DATETIME(3)`, **toujours en UTC** (Prisma écrit en UTC ; les triggers utilisent
  `UTC_TIMESTAMP()`). Le fuseau de l'organisation (`app.timezone`) ne sert qu'à l'affichage et aux
  regroupements par jour, calculés par l'API : aucune table de fuseaux n'est requise côté serveur.
- Jeu de caractères `utf8mb4`, collation `utf8mb4_unicode_ci` : recherches **insensibles à la casse
  et aux accents** (« cable » trouve « Câble ») ; l'unicité des noms est appréciée de la même façon.
- Listes d'emails (`email_settings.recipients`, `alert_rules.email_recipients`) : colonnes JSON.

## Installation de la base (XAMPP)

1. Panneau de contrôle XAMPP : démarrer **MySQL**.
2. Créer les bases et le compte (phpMyAdmin › onglet SQL, ou `C:\xampp\mysql\bin\mysql.exe -u root`) :

```sql
CREATE DATABASE gestock_it      CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE gestock_it_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'gestock'@'localhost' IDENTIFIED BY 'gestock_dev_password';
CREATE USER 'gestock'@'127.0.0.1' IDENTIFIED BY 'gestock_dev_password';
-- gestock_it, puis gestock_it_test et les bases temporaires de vérification des sauvegardes
GRANT ALL PRIVILEGES ON `gestock\_it`.*   TO 'gestock'@'localhost', 'gestock'@'127.0.0.1';
GRANT ALL PRIVILEGES ON `gestock\_it\_%`.* TO 'gestock'@'localhost', 'gestock'@'127.0.0.1';
```

3. `backend/.env` : `DATABASE_URL=mysql://gestock:gestock_dev_password@127.0.0.1:3306/gestock_it`
4. `cd backend && npx prisma migrate deploy && npm run seed`

> Le MariaDB de XAMPP fonctionne en mode SQL **non strict**. L'application valide toutes les
> saisies (longueurs, valeurs) avant d'écrire ; pour un serveur de production, préférez le mode
> strict (`sql_mode=STRICT_TRANS_TABLES,...`), activé d'office dans le déploiement Docker.
> Les 160 tests passent dans les deux modes.

## Migrations

| Migration | Contenu |
|---|---|
| `schema_initial` | Tables, clés, index, énumérations (généré par Prisma) |
| `integrite_stock_et_audit` | SQL écrit à la main : contraintes CHECK, 16 triggers, procédure de hiérarchie, vue, fonction de numérotation |

Les règles de la 2ᵉ migration sont invisibles pour Prisma (qui ne gère ni triggers ni CHECK) ;
elles ne sont donc jamais supprimées par une migration ultérieure.

> Historique : jusqu'à la version 1.0, la base était PostgreSQL 16. La migration vers MariaDB
> a repris toutes les règles à l'identique (mêmes codes d'erreur, mêmes tests).
> Les clés étrangères sont en `ON UPDATE RESTRICT` (les UUID ne changent jamais) : MariaDB
> l'impose pour poser des contraintes CHECK sur ces colonnes.

## Tables (28 + vue)

| Domaine | Tables |
|---|---|
| Sécurité | `users`, `roles`, `permissions`, `role_permissions`, `user_sessions` |
| Organisation | `departments` → `units` → `services`, `beneficiaries` |
| Référentiels | `categories`, `brands`, `units_of_measure`, `suppliers`, `storage_locations` |
| Stock | `articles`, `stock_balances`, `stock_movements`, `stock_movement_items`, `attachments`, `document_sequences` |
| Alertes | `alert_rules`, `alert_logs`, `notifications` |
| Audit | `audit_logs`, `audit_logs_truncate_guard` (garde technique, toujours vide) |
| Paramètres | `system_settings`, `email_settings` |
| Vue | `v_stock_state` |

### Points de conception

- **Mouvement = en-tête + lignes.** `stock_movements` porte le type (`ENTREE`, `SORTIE`,
  `REGULARISATION`), le numéro de bon, le fournisseur ou le bénéficiaire ; `stock_movement_items`
  porte article, quantité (toujours > 0) et sens (`ENTRANT` / `SORTANT`).
- **Rattachement figé.** Une sortie enregistre le département, l'unité et le service
  du bénéficiaire *au moment de la sortie* : les statistiques restent justes si l'agent change de service.
- **Consommable / durable** : `articles.nature`, proposée par défaut par la catégorie.
- **Anti-doublon des alertes** : `alert_logs.open_key` vaut la clé de l'alerte tant qu'elle est
  active (contrainte d'unicité) puis `NULL` une fois résolue.
- **Mots de passe** : Argon2id. **Jetons de session** : stockés hachés (`user_sessions`).
- **Utilisateurs** jamais supprimés : désactivés (`status = INACTIF`), pour préserver l'audit.

## Règles garanties par la base

Ces règles s'appliquent même si l'API est contournée (phpMyAdmin compris). Les erreurs sont levées
par `SIGNAL SQLSTATE '45000'` sous la forme `GESTOCK[CODE] message`, que l'API renvoie en HTTP 409
avec le code et le message.

| Règle | Mécanisme | Code d'erreur |
|---|---|---|
| Le solde est créé avec le stock initial | trigger `articles` AFTER INSERT | |
| Le stock initial est figé (correction = régularisation) | trigger `articles` BEFORE UPDATE | `STOCK_INITIAL_FIGE` |
| Stock jamais négatif, sorties concurrentes sérialisées | trigger sur les lignes : `SELECT … FOR UPDATE` du solde + CHECK `quantity >= 0` | `STOCK_INSUFFISANT` |
| Stock avant / après calculé par la base | trigger sur les lignes (valeurs du client ignorées) | |
| Sens cohérent avec le type (entrée = entrant...) | trigger sur les lignes | `SENS_INVALIDE` |
| Lignes de mouvement non modifiables / non supprimables | trigger | `MOUVEMENT_IMMUABLE` |
| Mouvement non supprimable ; seule transition : VALIDE → ANNULE | trigger | `MOUVEMENT_IMMUABLE`, `MOUVEMENT_ANNULE` |
| L'annulation restitue le stock (refusée si le stock deviendrait négatif) | trigger AFTER UPDATE | `ANNULATION_IMPOSSIBLE` |
| Annulation tracée (qui, quand, pourquoi) | CHECK | |
| Sortie : bénéficiaire, rattachement complet et motif obligatoires | CHECK | |
| Régularisation : justification obligatoire | CHECK | |
| Seuil critique ≤ seuil minimum | CHECK | |
| Stock par emplacement jamais négatif ; somme des emplacements = stock total | CHECK + triggers lignes, annulations, transferts | `STOCK_INSUFFISANT`, `ANNULATION_IMPOSSIBLE` |
| Transfert non modifiable ni supprimable ; seule l'annulation (renvoi à l'origine) | triggers | `MOUVEMENT_IMMUABLE` |
| Hiérarchie Département > Unité > Service cohérente | triggers bénéficiaires et sorties | `HIERARCHIE_INVALIDE` |
| Un élément utilisé ne change pas de parent | triggers unités / services | `HIERARCHIE_UTILISEE` |
| Journal d'audit en lecture seule (UPDATE, DELETE) | triggers | `AUDIT_IMMUABLE` |
| Journal d'audit : vidage (TRUNCATE) impossible | clé étrangère de la table de garde `audit_logs_truncate_guard` (MariaDB n'a pas de trigger sur TRUNCATE) | erreur 1701 |
| Numéros de bon uniques et sans trou, même en parallèle | `gestock_next_document_number('BS', date)` → `BS-2026-00001` | |

> L'API vérifie aussi le stock (avec un message clair) avant d'écrire. Les triggers sont le
> filet de sécurité qui garantit l'intégrité quoi qu'il arrive.

## Vue `v_stock_state`

Recalcule pour chaque article, à partir des seuls mouvements **validés** :

```
Stock disponible = Stock initial + Entrées - Sorties + Ajustements
```

Vue en `SQL SECURITY INVOKER` (droits du lecteur : restaurable sur un autre serveur).
Colonnes : code, désignation, catégorie, unité, stock initial, total entrées, total sorties,
ajustements, `computed_quantity`, `available_quantity` (solde maintenu par trigger),
`ecart` (doit toujours valoir 0), seuils, `stock_state` (`RUPTURE`, `CRITIQUE`, `FAIBLE`, `NORMAL`).

```sql
SELECT code, designation, available_quantity, stock_state FROM v_stock_state WHERE ecart <> 0; -- doit être vide
```

## Rôles et permissions

La matrice est définie dans [backend/src/config/permissions.ts](../backend/src/config/permissions.ts)
et recopiée en base par le seed (34 permissions).

| Rôle | Permissions |
|---|---|
| Super Administrateur | toutes (34) |
| Administrateur | 14, uniquement `*.view` et `reports.export` |
| GESMAT | consultation + articles, marques, fournisseurs, emplacements, entrées, sorties, régularisations, annulations, bénéficiaires (25) |

Choix à valider : le GESMAT peut **annuler** un mouvement (avec justification tracée) et
**gérer les bénéficiaires** (pour pouvoir servir un nouvel agent). Les catégories, unités de mesure
et la structure organisationnelle restent réservées au Super Administrateur.

## Seed et premier Super Administrateur

```bash
cd backend
npm run create:superadmin   # crée uniquement le Super Admin (+ rôles/permissions)
npm run seed                # référence + Super Admin + données de démonstration
npm run seed:base           # référence + Super Admin, sans démonstration (production)
```

Variables lues dans `backend/.env` : `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`,
`SUPERADMIN_FIRST_NAME`, `SUPERADMIN_LAST_NAME`, `DEMO_PASSWORD`. Le Super Admin devra changer son
mot de passe à la première connexion ; un compte existant n'est jamais modifié.

Données de démonstration : 3 départements, 6 unités, 11 services, 12 bénéficiaires,
les 5 catégories initiales, 14 articles, 3 fournisseurs, comptes `gesmat@gestock.local` et
`admin@gestock.local`, environ 64 mouvements sur 45 jours, dont une régularisation d'inventaire,
une sortie annulée, un article en rupture, un en stock critique et un en stock faible. Le
générateur est déterministe : les données sont identiques à chaque réinitialisation.

Pour repartir d'une base vide (développement uniquement, **efface toutes les données**) :
supprimer puis recréer la base `gestock_it` (phpMyAdmin), puis `npx prisma migrate deploy && npm run seed`.

## Tests

`npm test` utilise une base séparée `gestock_it_test`, créée et migrée automatiquement
(`TEST_DATABASE_URL` pour la changer). 28 tests vérifient notamment les sorties concurrentes,
le refus du stock négatif, l'immuabilité des mouvements et de l'audit, l'annulation, la
hiérarchie, la numérotation parallèle et la matrice RBAC.
