# Organisation administrative et bénéficiaires

## Hiérarchie

```
DÉPARTEMENT → DIRECTION → UNITÉ → SERVICE → bénéficiaires
```

Chaque niveau a un **code** unique (majuscules, chiffres, `-`, `_`), un **nom** unique dans son
parent, une description et un statut (actif / désactivé).

| Règle | Comportement |
|---|---|
| Parent obligatoire | une direction exige un département, une unité une direction, un service une unité |
| Parent actif | impossible de créer ou rattacher sous un élément désactivé |
| Réactivation | refusée tant que le parent est désactivé |
| Changement de parent | permis tant que l'élément n'est pas utilisé ; sinon refus `HIERARCHIE_UTILISEE` (trigger MariaDB) |
| Suppression | uniquement si aucun sous-élément, bénéficiaire ou mouvement n'y est rattaché ; sinon il faut désactiver |
| Désactivation | l'élément disparaît des formulaires, l'historique est conservé |

## Bénéficiaires

Champs : nom, postnom, prénom, fonction, email, téléphone, département, unité, service, statut.
Il n'y a pas de matricule : un agent est identifié par son nom complet et son rattachement. Les noms et postnoms sont enregistrés en majuscules, le prénom avec une
majuscule initiale, l'email en minuscules.

- Deux agents du même service ne peuvent pas porter le même nom complet (comparaison sans tenir
  compte des majuscules ni des accents) ; des homonymes dans des services différents sont acceptés.
- Le rattachement est vérifié par l'API (message précis) **et** par un trigger MariaDB.
- Une mutation (changement de service) est tracée avec l'ancien et le nouveau rattachement.
- Un bénéficiaire ayant reçu des sorties ne peut pas être supprimé, seulement désactivé.
- Un bénéficiaire désactivé n'est plus proposé pour les sorties.
- La recherche accepte plusieurs mots (« mbuyi patrick ») sur les noms, la fonction et l'email.

## Listes déroulantes dépendantes

Le composant `OrgCascadeSelect` (frontend) est utilisé partout (formulaires et filtres) :
le choix du département filtre les directions, la direction filtre les unités, l'unité filtre les
services. Changer un niveau vide les niveaux inférieurs. Les données viennent d'un seul appel
`GET /api/organization/tree` mis en cache et rafraîchi après chaque modification.

## Droits

| Action | Super Admin | Administrateur | GESMAT |
|---|:-:|:-:|:-:|
| Consulter départements, directions, unités, services | ✔ | ✔ | ✔ |
| Créer / modifier / désactiver / supprimer la structure | ✔ | | |
| Consulter les bénéficiaires | ✔ | ✔ | ✔ |
| Gérer les bénéficiaires | ✔ | | ✔ |

## API

| Méthode | Route | Permission |
|---|---|---|
| GET | `/api/organization/tree?activeOnly=true` | `organization.view` ou `beneficiaries.view` |
| GET | `/api/{departments,directions,units,services}?search&status&departmentId&directionId&unitId&page&pageSize&sort&order` | `organization.view` |
| GET | `/api/{niveau}/:id` | `organization.view` |
| POST | `/api/{niveau}` `{ code, name, description, parentId }` | `organization.manage` |
| PATCH | `/api/{niveau}/:id` | `organization.manage` |
| PATCH | `/api/{niveau}/:id/status` `{ status, reason }` | `organization.manage` |
| DELETE | `/api/{niveau}/:id` | `organization.manage` |
| GET | `/api/beneficiaries?search&status&departmentId&directionId&unitId&serviceId&page&pageSize` | `beneficiaries.view` |
| GET | `/api/beneficiaries/lookup?q=...` (actifs, avec rattachement : formulaire de sortie) | `beneficiaries.view` |
| GET | `/api/beneficiaries/:id` | `beneficiaries.view` |
| POST / PATCH | `/api/beneficiaries`, `/api/beneficiaries/:id` | `beneficiaries.manage` |
| PATCH | `/api/beneficiaries/:id/status` | `beneficiaries.manage` |
| DELETE | `/api/beneficiaries/:id` | `beneficiaries.manage` |

Toutes les écritures sont inscrites au journal d'audit (catégorie `ORGANISATION`, données avant/après).
