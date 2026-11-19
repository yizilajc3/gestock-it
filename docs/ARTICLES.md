# Articles et référentiels du stock

## Référentiels

| Référentiel | Champs | Gestion |
|---|---|---|
| Catégories | code, nom, description, nature par défaut (consommable / durable) | Super Admin |
| Unités de mesure | nom, abréviation | Super Admin |
| Marques | nom | Super Admin, GESMAT |
| Fournisseurs | code, raison sociale, contact, téléphone, email, NIF/RCCM, adresse, notes | Super Admin, GESMAT |
| Emplacements | code, nom, description | Super Admin, GESMAT |

Tous les rôles peuvent les consulter. Règles communes :
- codes et noms uniques (sans tenir compte de la casse) ;
- suppression uniquement si aucun article (ni entrée, pour un fournisseur) n'y fait référence, sinon désactivation ;
- un élément désactivé n'est plus proposé dans les formulaires mais reste affiché sur les articles existants ;
- toutes les écritures sont inscrites au journal d'audit (catégorie `REFERENTIEL`, avant/après).

Un seul service générique gère les cinq référentiels
([referentials.config.ts](../backend/src/modules/referentials/referentials.config.ts)) ;
côté interface, une seule page configurable
([referentialConfigs.ts](../frontend/src/pages/stock/referentials/referentialConfigs.ts)).

## Articles

| Champ | Règle |
|---|---|
| Code article | unique ; vide = attribué automatiquement (`ART-0001`, `ART-0002`...), sans doublon même en création simultanée |
| Désignation, référence, description, marque, modèle | désignation obligatoire |
| Catégorie, unité de mesure | obligatoires, actives |
| Nature | consommable ou équipement durable, proposée par la catégorie |
| Stock initial | ≥ 0, **figé après création** : toute correction passe par une régularisation |
| Stock disponible | calculé par PostgreSQL : initial + entrées − sorties ± régularisations |
| Seuil minimum, seuil critique | entiers ≥ 0, critique ≤ minimum |
| Fournisseur habituel, emplacement | facultatifs, actifs |
| Statut | actif / désactivé — **un article n'est jamais supprimé** (traçabilité) |

### État du stock

| État | Condition | Couleur |
|---|---|---|
| Rupture | disponible = 0 | rouge plein |
| Critique | disponible ≤ seuil critique | rouge |
| Stock faible | disponible ≤ seuil minimum | orange |
| Normal | au-dessus du seuil minimum | vert |

Même règle dans l'API (`stockStateOf`) et dans la vue PostgreSQL `v_stock_state`.

### Écrans

- **Articles** : synthèse cliquable par état (filtre aussi accessible par l'URL `?etat=RUPTURE`),
  recherche (code, désignation, référence, modèle, marque), filtres catégorie / nature / état / statut, tri.
- **Fiche article** : identification, calcul détaillé du stock, seuils, 15 derniers mouvements avec
  stock avant → après (les mouvements annulés sont barrés).
- **Formulaire** : code automatique, nature proposée par la catégorie, stock initial verrouillé en modification.

### Droits

| Action | Super Admin | Administrateur | GESMAT |
|---|:-:|:-:|:-:|
| Consulter articles et fiches | ✔ | ✔ | ✔ |
| Créer un article | ✔ | | ✔ |
| Modifier une fiche | ✔ | | ✔ |
| Désactiver / réactiver | ✔ | | ✔ |
| Supprimer | — | — | — |

## API

| Méthode | Route | Permission |
|---|---|---|
| GET | `/api/articles?search&categoryId&brandId&supplierId&storageLocationId&nature&status&stockState&sort&order&page&pageSize` | `articles.view` |
| GET | `/api/articles/summary` (nombre d'articles actifs par état) | `articles.view` |
| GET | `/api/articles/lookup?q=` (articles actifs avec stock : entrées / sorties) | `articles.view` |
| GET | `/api/articles/:id` (fiche + derniers mouvements) | `articles.view` |
| POST | `/api/articles` | `articles.create` |
| PATCH | `/api/articles/:id` | `articles.update` |
| PATCH | `/api/articles/:id/status` | `articles.deactivate` |
| GET | `/api/referentials/options` (référentiels actifs pour les formulaires) | `referentials.view` ou `articles.view` |
| GET / POST / PATCH / DELETE | `/api/{categories,brands,units-of-measure,suppliers,storage-locations}` (+ `/:id/status`) | lecture `referentials.view`, écriture selon le tableau ci-dessus |
