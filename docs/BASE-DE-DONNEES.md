# Base de données GESTOCK IT

PostgreSQL 16, modèle géré par Prisma ([backend/prisma/schema.prisma](../backend/prisma/schema.prisma)).
Tous les identifiants principaux sont des UUID générés par PostgreSQL (`gen_random_uuid()`).

## Migrations

| Migration | Contenu |
|---|---|
| `schema_initial` | Tables, clés, index, énumérations (généré par Prisma) |
| `integrite_stock_et_audit` | SQL écrit à la main : contraintes CHECK, triggers, vue, numérotation |
| `hierarchie_sortie_champs_manquants` | Correctif : message d'erreur exact pour une sortie incomplète |
| `sessions_rotation_jetons` | Rotation des jetons de session et motif de révocation (phase 3) |

Les règles de la 2ᵉ migration sont invisibles pour Prisma (qui ne gère ni triggers ni CHECK) ;
elles ne sont donc jamais supprimées par une migration ultérieure.

## Tables (27 + vue)

| Domaine | Tables |
|---|---|
| Sécurité | `users`, `roles`, `permissions`, `role_permissions`, `user_sessions` |
| Organisation | `departments` → `directions` → `units` → `services`, `beneficiaries` |
| Référentiels | `categories`, `brands`, `units_of_measure`, `suppliers`, `storage_locations` |
| Stock | `articles`, `stock_balances`, `stock_movements`, `stock_movement_items`, `attachments`, `document_sequences` |
| Alertes | `alert_rules`, `alert_logs`, `notifications` |
| Audit | `audit_logs` |
| Paramètres | `system_settings`, `email_settings` |
| Vue | `v_stock_state` |

### Points de conception

- **Mouvement = en-tête + lignes.** `stock_movements` porte le type (`ENTREE`, `SORTIE`,
  `REGULARISATION`), le numéro de bon, le fournisseur ou le bénéficiaire ; `stock_movement_items`
  porte article, quantité (toujours > 0) et sens (`ENTRANT` / `SORTANT`).
- **Rattachement figé.** Une sortie enregistre le département, la direction, l'unité et le service
  du bénéficiaire *au moment de la sortie* : les statistiques restent justes si l'agent change de service.
- **Consommable / durable** : `articles.nature`, proposée par défaut par la catégorie.
- **Anti-doublon des alertes** : `alert_logs.open_key` vaut la clé de l'alerte tant qu'elle est
  active (contrainte d'unicité) puis `NULL` une fois résolue.
- **Mots de passe** : Argon2id. **Jetons de session** : stockés hachés (`user_sessions`).
- **Utilisateurs** jamais supprimés : désactivés (`status = INACTIF`), pour préserver l'audit.

## Règles garanties par PostgreSQL

Ces règles s'appliquent même si l'API est contournée. Les erreurs sont levées sous la forme
`GESTOCK[CODE] message`, que l'API renvoie en HTTP 409 avec le code et le message.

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
| Hiérarchie Département > Direction > Unité > Service cohérente | triggers bénéficiaires et sorties | `HIERARCHIE_INVALIDE` |
| Un élément utilisé ne change pas de parent | triggers directions / unités / services | `HIERARCHIE_UTILISEE` |
| Journal d'audit en lecture seule (UPDATE, DELETE, TRUNCATE) | triggers | `AUDIT_IMMUABLE` |
| Numéros de bon uniques et sans trou, même en parallèle | `gestock_next_document_number('BS')` → `BS-2026-00001` | |

> L'API vérifie aussi le stock (avec un message clair) avant d'écrire. Les triggers sont le
> filet de sécurité qui garantit l'intégrité quoi qu'il arrive.

## Vue `v_stock_state`

Recalcule pour chaque article, à partir des seuls mouvements **validés** :

```
Stock disponible = Stock initial + Entrées - Sorties + Ajustements
```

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

Données de démonstration : 3 départements, 5 directions, 6 unités, 11 services, 12 bénéficiaires,
les 5 catégories initiales, 14 articles, 3 fournisseurs, comptes `gesmat@gestock.local` et
`admin@gestock.local`, environ 64 mouvements sur 45 jours, dont une régularisation d'inventaire,
une sortie annulée, un article en rupture, un en stock critique et un en stock faible. Le
générateur est déterministe : les données sont identiques à chaque réinitialisation.

Pour repartir d'une base vide (développement uniquement, **efface toutes les données**) :

```bash
npm run db:reset   # supprime la base, rejoue les migrations, puis le seed
```

## Tests

`npm test` utilise une base séparée `gestock_it_test`, créée et migrée automatiquement
(`TEST_DATABASE_URL` pour la changer). 28 tests vérifient notamment les sorties concurrentes,
le refus du stock négatif, l'immuabilité des mouvements et de l'audit, l'annulation, la
hiérarchie, la numérotation parallèle et la matrice RBAC.
