# Rapports, exports PDF et Excel

Chaque écran de rapport propose un bouton **Exporter** (Excel ou PDF) qui reprend **exactement les
filtres affichés**. Les exports sont générés par le serveur (ExcelJS, PDFKit), téléchargés de façon
authentifiée et **tracés dans le journal d'audit** (action « Export », filtres et nombre de lignes).
Permission : `reports.export` (tous les rôles, en lecture) + la permission de consultation du rapport.

| Rapport | Écran | Excel | PDF | Contenu |
|---|---|:-:|:-:|---|
| État du stock | Rapports > État du stock | ✔ | ✔ | code, désignation, catégorie, unité, stock initial (ou début de période), entrées, sorties, ajustements, disponible, seuil, état + totaux. Impression directe aussi disponible |
| Mouvements | Entrées, Sorties, Régularisations, Historique | ✔ | ✔ | une ligne par article de chaque bon : n°, date, type, statut, fournisseur / bénéficiaire, service, article, quantité signée, P.U., stock avant / après, gestionnaire |
| Analyse des consommations | Rapports > Articles les plus consommés, par département, par service | ✔ (5 feuilles) | ✔ | articles (quantité et nombre de sorties), départements, services, bénéficiaires, forte hausse |
| Journal d'audit | Audit > Journal / Connexions / Modifications | ✔ | ✔ | date, utilisateur, rôle, action, type, description, article, avant / après, référence, motif, IP |
| Rapport périodique | Rapports > Rapports périodiques | ✔ (5 feuilles) | ✔ | articles les plus sortis, départements, ruptures, stock faible, recommandations ; **le PDF est joint à l'email** du rapport |
| Bons d'entrée / sortie / régularisation | détail d'un bon, listes des bons | | ✔ | bon officiel avec signatures (voir [MOUVEMENTS.md](MOUVEMENTS.md)) |

## Format

- **Excel** : une feuille **Synthèse** (critères, chiffres clés, points d'attention) puis une feuille
  par tableau, titre et filtres en en-tête, ligne d'en-tête figée et filtrable, **vrais nombres et
  vraies dates** (triables, calculables), ligne de totaux, mise en page paysage ajustée à la largeur.
- **PDF** : un vrai rapport, A4 paysage :
  - **en-tête** de l'organisation, titre, **référence unique** (`RPT-AAAAMMJJ-HHMMSS`), date d'édition
    et auteur ;
  - **critères** du rapport (budget, période, filtres) dans un encadré ;
  - **chiffres clés** en vignettes (en couleur : vert = bon, orange = à surveiller, rouge = critique) ;
  - **points d'attention** calculés (ruptures, articles critiques, licences expirées, départements en
    retard, échecs de connexion, lignes sans prix…) ;
  - **sections numérotées**, regroupement par catégorie / fournisseur / département avec
    **sous-totaux**, états colorés, ligne de total ; les colonnes entièrement vides ne sont pas imprimées ;
  - tableau paginé avec en-tête répété « (suite) », bandeau courant sur les pages suivantes ;
  - zone de **signatures** (« Établi par » / « Visa du responsable ») ;
  - pied de page : organisation, titre et référence, « Page x / y ».
  Le PDF joint à l'email du rapport périodique a la même présentation (sans signatures).
- Limite de 20 000 lignes par export.

## API

| Route | Filtres |
|---|---|
| `GET /api/reports/stock-state.{xlsx,pdf}` | `search, categoryId, nature, stockState, status, from, to` |
| `GET /api/reports/movements.{xlsx,pdf}` | `type, status, from, to, supplierId, beneficiaryId, articleId, departmentId, serviceId, search` |
| `GET /api/reports/consumption.{xlsx,pdf}` | `period` (`today, week, month, 15d, 30d, custom` + `from, to`) |
| `GET /api/reports/audit.{xlsx,pdf}` | `view, search, action, category, userId, articleId, movementRef, from, to` |
| `GET /api/reports/periodic/:id.{xlsx,pdf}` | - |
