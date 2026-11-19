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
   trigger PostgreSQL refait le contrôle en dernier recours.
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

Champs : date, bénéficiaire (recherche par matricule, nom, postnom, prénom), motif (liste de motifs
courants ou saisie libre), observation, lignes (article actif, quantité entière > 0).

- Le **département, la direction, l'unité et le service** sont repris automatiquement de la fiche du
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
