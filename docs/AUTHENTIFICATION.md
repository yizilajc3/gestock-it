# Authentification, sessions et droits

## Vue d'ensemble

```
Connexion  ──► jeton d'accès JWT (15 min, en mémoire dans React)
           └─► jeton de rafraîchissement (cookie httpOnly, SameSite=Strict, Path=/api/auth)
Requête    ──► Authorization: Bearer <jeton d'accès>
               └─► l'API relit en base : session active ? compte actif ? permissions du rôle ?
401        ──► l'interface rafraîchit la session une seule fois puis rejoue la requête
```

## Règles de sécurité appliquées

| Règle | Détail |
|---|---|
| Hachage | Argon2id (19 Mio, 2 itérations) |
| Politique de mot de passe | 10 caractères min., une majuscule, une minuscule, un chiffre |
| Verrouillage du compte | à partir de 5 échecs (`LOGIN_MAX_ATTEMPTS`) : blocage de 1 min, puis 2, 4, 8... plafonné à `LOGIN_WINDOW_MINUTES` (15) ; remis à zéro par une connexion réussie. Un email inconnu reçoit exactement les mêmes réponses (échecs comptés dans le journal d'audit) |
| Limitation par IP | 20 tentatives / 15 min sur `/auth/login` (`LOGIN_RATE_LIMIT`) |
| Message d'échec | identique que l'email existe ou non (pas d'énumération des comptes) |
| Jeton d'accès | HS256, émetteur et audience vérifiés, 15 min, jamais stocké dans le navigateur |
| Jeton de rafraîchissement | 384 bits aléatoires, stocké **haché** en base, renouvelé à chaque usage |
| Vol de jeton | réutilisation d'un ancien jeton (> 30 s) → session révoquée |
| Inactivité | 30 min sans activité → session fermée (`security.sessionTimeoutMinutes`) |
| Révocation immédiate | déconnexion, désactivation, réinitialisation ou changement de rôle s'appliquent à la requête suivante |
| Mot de passe provisoire | changement obligatoire à la 1ʳᵉ connexion : toutes les routes métier renvoient 403 `MOT_DE_PASSE_A_CHANGER` |
| Changement de mot de passe | ferme toutes les autres sessions de l'utilisateur |
| Routes inconnues | 401 pour un visiteur non connecté (les routes existantes ne sont pas révélées) |

## Contrôle d'accès (RBAC)

Chaque route déclare sa permission : `requirePermission('users.manage')`.
Le frontend masque menus et boutons **pour le confort uniquement** : un appel direct à l'API sans la
permission renvoie **403 `ACCES_REFUSE`**. Les tests `tests/users.test.ts` vérifient notamment que
l'Administrateur ne peut rien modifier, même en appelant l'API directement.

Garde-fous supplémentaires :
- un utilisateur ne peut ni se désactiver ni changer son propre rôle ;
- il reste toujours au moins un Super Administrateur actif ;
- changer un rôle exige aussi `roles.manage`.

## API

| Méthode | Route | Accès |
|---|---|---|
| POST | `/api/auth/login` | public |
| POST | `/api/auth/refresh` | cookie de session |
| POST | `/api/auth/logout` | connecté |
| GET | `/api/auth/me` | connecté |
| POST | `/api/auth/change-password` | connecté |
| GET | `/api/users?page&pageSize&search&role&status&sort&order` | `users.view` |
| GET | `/api/users/:id` | `users.view` |
| POST | `/api/users` | `users.manage` (+ `roles.manage` implicite : Super Admin) |
| PATCH | `/api/users/:id` | `users.manage` (+ `roles.manage` pour changer le rôle) |
| PATCH | `/api/users/:id/status` | `users.manage` |
| POST | `/api/users/:id/reset-password` | `users.manage` |
| GET | `/api/roles` | `users.view` |

Toutes les opérations sont inscrites au journal d'audit : `CONNEXION`, `ECHEC_CONNEXION`,
`DECONNEXION` (y compris automatique), `CHANGEMENT_MOT_DE_PASSE`, `CREATION`, `MODIFICATION`
(avec données avant/après), `ACTIVATION`, `DESACTIVATION`. Les mots de passe et jetons ne sont jamais journalisés.

## Écrans

- `/connexion` : connexion (redirection vers la page demandée après connexion)
- `/changer-mot-de-passe` : imposé tant que le mot de passe est provisoire
- `/mon-compte/mot-de-passe` : changement volontaire (menu du profil)
- `/admin/utilisateurs` : liste paginée, recherche, filtres, création, modification, activation,
  réinitialisation (le mot de passe provisoire n'est affiché qu'une fois)
- `/admin/roles` : rôles et matrice des permissions (consultation)

Le menu latéral et la recherche globale n'affichent que les modules autorisés pour le rôle connecté.
