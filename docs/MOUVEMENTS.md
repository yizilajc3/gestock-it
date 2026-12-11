# Mouvements de stock

Trois types de mouvements, tous enregistrés par le même service transactionnel
([movements.service.ts](../backend/src/modules/movements/movements.service.ts)) :

| Type | Numéro | Saisie | Effet |
|---|---|---|---|
| Entrée | `BE-AAAA-00001` | GESMAT (`entries.create`) | + stock |
| Sortie | `BS-AAAA-00001` | GESMAT (`exits.create`) | − stock |
| Régularisation | `RG-AAAA-00001` | GESMAT (`adjustments.create`) | ± stock, justification obligatoire |

Les préfixes sont des paramètres (`documents.entryPrefix`...). La numérotation est annuelle,
atomique et sans doublon.

## Garanties

1. **Transaction unique** : en-tête, lignes, pièces jointes et journal d'audit sont écrits ensemble
   ou pas du tout.
2. **Verrouillage** : les soldes des articles du bon sont verrouillés (`SELECT … FOR UPDATE`, ordre
   fixe pour éviter les interblocages) avant tout contrôle.
3. **Stock jamais négatif** : pour une sortie (ou une régularisation en retrait), toutes les lignes
   sont contrôlées ; le message liste chaque article insuffisant avec disponible / demandé. Le
   trigger MariaDB refait le contrôle en dernier recours.
4. **Le client n'est jamais cru** : stock avant / après calculés par la base ; rattachement d'une
   sortie repris de la fiche du bénéficiaire.
5. **Immuable** : un bon validé n'est ni modifié ni supprimé. L'**annulation** (motif d'au moins
   10 caractères, `movements.cancel`) rétablit le stock ; elle est refusée si le stock deviendrait
   négatif (ex. entrée déjà consommée). Le bon reste visible, marqué « annulé ».
6. **Audit** : une ligne par article (stock avant / après, référence du bon, motif) pour la
   création comme pour l'annulation.

## Entrées

Champs : date (jamais dans le futur), fournisseur actif, n° de facture / BL, observation, pièces
justificatives, et une ou plusieurs lignes (article actif, quantité entière > 0, prix unitaire
facultatif à 2 décimales). Un article ne peut figurer qu'une fois par bon.

Écrans : liste filtrable (recherche n° / facture / fournisseur / article, fournisseur, statut,
période), formulaire de saisie avec recherche d'article et aperçu du stock après validation,
détail du bon, **Bons d'entrée** (accès direct aux PDF).

## Sorties

Champs : date, bénéficiaire (recherche par nom, postnom, prénom), motif (liste de motifs
courants ou saisie libre), observation, lignes (article actif, quantité entière > 0).

- Le **département, l'unité et le service** sont repris automatiquement de la fiche du
  bénéficiaire au moment de la sortie (les valeurs éventuellement envoyées par le client sont
  ignorées) et figés sur le bon : les statistiques restent exactes même après une mutation.
- Un bénéficiaire désactivé, ou rattaché à un élément désactivé, est refusé.
- L'interface affiche le stock disponible et le stock après sortie, et bloque une quantité
  supérieure au disponible. L'API refait le contrôle **sous verrou** : si un autre gestionnaire a
  sorti le même article entre-temps, la sortie est refusée (409 `STOCK_INSUFFISANT`) avec le détail
  par article, les lignes concernées sont signalées et leur stock relu.
- Deux sorties simultanées des dernières unités : une seule aboutit (testé).
- Le GESMAT valide directement ; son identité, la date et l'heure sont enregistrées.
- Bon de sortie PDF avec rattachement complet du bénéficiaire et signatures gestionnaire / bénéficiaire.

API : `GET/POST /api/exits`, `GET /api/exits/:id`, `GET /api/exits/:id/pdf`,
`POST /api/exits/:id/cancel`, filtres `beneficiaryId`, `departmentId`, `serviceId`, `articleId`, période.

## Reprise d'historique (mouvements d'avant l'application)

Les articles sont créés avec leur **stock réel du jour** (stock initial). Les entrées et sorties faites
**avant** la mise en service se saisissent ensuite avec leur vraie date, en cochant
**« Reprise d'historique »** sur le bon d'entrée ou de sortie.

- **Stock actuel inchangé** : ni le stock total ni celui des emplacements ne bougent.
- **Stock de départ recalculé** : une entrée reprise diminue le stock initial de l'article, une sortie
  reprise l'augmente. On a toujours `stock initial + mouvements = stock actuel` (écart nul dans
  `v_stock_state`), et la fiche de stock reconstitue la chronologie complète.
- **Numéro dans l'année du bon** : une reprise datée de 2025 reçoit un numéro `BE-…-2025-…`.
- **Contrôles** :
  - la date est obligatoire et doit précéder la création de chaque article dans l'application ;
  - la chronologie reconstituée (stock de départ, puis tous les mouvements dans l'ordre des dates)
    ne doit jamais passer sous zéro. Code `CHRONOLOGIE_NEGATIVE` sinon.
    **Conseil : saisir d'abord les sorties antérieures, puis les entrées.**
  - une reprise ne réceptionne pas de commande fournisseur ; elle respecte la clôture des exercices.
- **Annulation** : elle rend au stock de départ ce que la reprise lui avait pris, avec le même
  contrôle de chronologie. Le stock actuel ne change pas.
- **En base** : colonne `stock_movements.is_historical`. Les triggers `trg_items_apply` et
  `trg_movements_cancel` ajustent `articles.initial_stock`. Ce champ reste figé pour tout autre usage
  (`trg_articles_protect`). La marque de reprise est immuable comme le reste du bon.
- La reprise est signalée dans le journal d'audit, sur le détail du bon, dans l'historique et sur le bon PDF.

## Régularisations et inventaires

Seule manière de corriger un stock (le stock initial et les bons validés sont immuables).
Justification d'au moins 10 caractères, pièce justificative possible (PV d'inventaire).

- **Mode inventaire** : on saisit la quantité physiquement comptée ; l'écart avec le stock
  théorique est calculé (+ ajout / − retrait). Une ligne sans écart est refusée.
- **Mode correction manuelle** : ajout ou retrait d'une quantité.
- Un retrait supérieur au disponible est refusé (contrôle sous verrou).

API : `GET/POST /api/adjustments`, `GET /api/adjustments/:id`, `/pdf`, `/cancel`.

## Stock par emplacement et transferts

- Le stock de chaque article est réparti entre les **emplacements** (magasins, rayons, salles).
  La somme des emplacements est toujours égale au stock total ; les deux sont tenus par les
  triggers de la base (`stock_location_balances`).
- Chaque ligne de bon porte son emplacement : celui choisi sur la ligne, sinon celui du bon
  (« Emplacement de réception », « Sortir du magasin », « Emplacement inventorié »), sinon
  l'emplacement habituel de l'article, sinon l'**emplacement par défaut**.
- Une sortie ou un retrait est refusé si l'emplacement n'a pas assez de stock, même si le stock
  total suffit : le message propose de choisir un autre emplacement ou de faire un transfert.
- Le stock initial d'un article est rangé dans son emplacement (ou l'emplacement par défaut).
- **Transfert** (`TR-BE-2026-00001`) : déplace des quantités d'un emplacement à un autre, sans
  changer le stock total. Contrôle du stock d'origine sous verrou, quantités avant/après des
  deux emplacements calculées par la base, audit par article. Un transfert n'est ni modifié ni
  supprimé ; son annulation renvoie le stock à l'origine, et elle est refusée si la destination
  en a déjà utilisé une partie.
  Bon PDF : `GET /api/transfers/:id/pdf` (permission `vouchers.view`), mention ANNULÉ si annulé.
- Un emplacement qui contient du stock, ou l'emplacement par défaut, ne peut être ni désactivé
  ni supprimé : transférez d'abord son stock. L'emplacement par défaut se change dans
  Référentiels › Emplacements (« Définir par défaut »).
- Changer l'emplacement habituel d'un article ne déplace pas son stock : faites un transfert.
- Le contrôle de cohérence (`GET /api/stock/integrity`) vérifie aussi que la somme des
  emplacements égale le stock total (`locationAnomalies`).

## État du stock

`GET /api/stock/state` (`stock.view`) recalcule l'état **depuis les mouvements validés** :

```
Stock disponible = Stock initial + Entrées − Sorties ± Ajustements
```

- Colonnes : code, désignation, catégorie, unité, stock initial (ou stock au début de la période),
  entrées, sorties, ajustements, stock disponible, seuil minimum, état.
- Filtres : recherche, catégorie, nature, état, statut de l'article, **période** (`from`, `to`) :
  stock d'ouverture = initial + mouvements antérieurs ; colonnes = mouvements de la période ;
  disponible = stock à la fin de la période.
- Totaux et répartition par état ; impression (mise en page A4 paysage).
- Requête SQL entièrement paramétrée (testée contre l'injection SQL).

`GET /api/stock/integrity` compare le solde maintenu par les triggers au recalcul complet : l'écran
« État du stock » affiche « Cohérence vérifiée » ou le nombre d'écarts.

## Historique des mouvements

`/mouvements` : toutes les entrées, sorties et régularisations (validées ou annulées), filtres
type, statut, période, recherche (n°, facture, fournisseur, bénéficiaire, article).

## Pièces justificatives

- Formats : PDF, PNG, JPEG, **vérifiés par la signature du fichier** (un exécutable renommé en
  `.pdf` est refusé), 5 Mo maximum (`UPLOAD_MAX_SIZE_MB`).
- Stockage sous un nom aléatoire (`uploads/AAAA/MM/uuid.ext`), empreinte SHA-256 enregistrée.
- Téléchargement uniquement via l'API authentifiée (`movements.view`).
- Une pièce n'est rattachable qu'à un seul bon, et seulement par la personne qui l'a téléversée.

## Bons PDF

`GET /api/{entries|exits|adjustments}/:id/pdf` (`vouchers.view`) : en-tête de l'organisation
(paramètres `organization.*`), références, tableau des articles, totaux (montant pour les
entrées), observation, signatures (gestionnaire / livreur ou bénéficiaire), filigrane « ANNULÉ »
et motif pour un bon annulé, pagination.

## API

| Méthode | Route | Permission |
|---|---|---|
| GET | `/api/entries?search&status&from&to&supplierId&articleId&page&pageSize` | `movements.view` |
| GET | `/api/entries/:id` | `movements.view` |
| POST | `/api/entries` | `entries.create` |
| POST | `/api/entries/:id/cancel` `{ reason }` | `movements.cancel` |
| GET | `/api/entries/:id/pdf` | `vouchers.view` |
| POST | `/api/attachments` (multipart, champ `file`) | `entries.create` |
| GET | `/api/attachments/:id` | `movements.view` |
| GET | `/api/movements` (tous types), `/api/movements/:id`, `/api/movements/:id/pdf` | `movements.view` / `vouchers.view` |
| GET | `/api/transfers?search&status&from&to&locationId&articleId`, `/api/transfers/:id` | `movements.view` |
| POST | `/api/transfers` `{ fromLocationId, toLocationId, reason?, lines }` | `transfers.create` |
| POST | `/api/transfers/:id/cancel` `{ reason }` | `movements.cancel` |
| GET | `/api/stock/locations?locationId&search&budget`, `/api/stock/articles/:id/locations` | `stock.view` |
| POST | `/api/storage-locations/:id/default` | `storage_locations.manage` |
