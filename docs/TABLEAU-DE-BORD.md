# Tableau de bord et analyses

## Périodes

Filtre commun (une ligne au-dessus des graphiques, mémorisé dans le navigateur) :
aujourd'hui, cette semaine (depuis lundi), ce mois (depuis le 1er), 15 derniers jours,
30 derniers jours, période personnalisée (dates de début et de fin).

Les bornes sont calculées dans le fuseau de l'organisation (paramètre `app.timezone`,
`Africa/Kinshasa` par défaut) : « aujourd'hui » couvre 00:00 - 23:59 heure locale.

## Indicateurs

| Indicateur | Définition |
|---|---|
| Articles en stock | articles actifs |
| Quantité totale disponible | somme des stocks disponibles (toutes unités) |
| Catégories | catégories actives |
| Entrées / sorties de la période | quantité totale **et** nombre de bons, mouvements validés uniquement |
| Articles en rupture | disponible = 0 |
| Articles en stock faible | 0 < disponible ≤ seuil minimum (dont critique) |
| À réapprovisionner | disponible ≤ seuil minimum (rupture comprise) |

Chaque indicateur mène à la liste correspondante (articles filtrés par état, entrées, sorties, état du stock).

## Graphiques

1. Évolution des entrées et sorties : quantités par jour (par semaine au-delà de 62 jours), série
   continue ; infobulle avec quantités et nombre de bons.
2. Articles les plus consommés : top 10 par quantité sortie.
3. à 6. Consommation par département, direction, unité, service : onglets dans une même carte.
7. Répartition du stock disponible par catégorie.

Plus la liste des articles à réapprovisionner, du plus urgent au moins urgent.

Chaque graphique a une **vue tableau** (icône en haut à droite) donnant les valeurs exactes.

## Couleurs et accessibilité

Vert pour les entrées, rouge pour les sorties (charte du cahier des charges), avec des teintes
validées pour la vision des couleurs déficiente (outil de contrôle de palette) :

| Mode | Entrées | Sorties | Écart daltonien (ΔE) |
|---|---|---|---|
| Clair | `#0f7a3a` | `#f2706b` | 9,2 (cible ≥ 8) |
| Sombre | `#30ad66` | `#be3a34` | 11,3 |

Les sorties sont aussi tracées **en tirets** : l'identité ne repose jamais sur la seule couleur.
Les classements utilisent une seule teinte (bleu) ; les libellés et valeurs restent en couleur de texte.

## API

`GET /api/analytics/dashboard?period=30d` (ou `period=custom&from=AAAA-MM-JJ&to=AAAA-MM-JJ`),
permission `dashboard.view` (tous les rôles).

## Analyse des consommations (Rapports)

Écrans « Articles les plus consommés », « Consommation par département » et « Consommation par
service » (même analyse, ordre des sections adapté), permission `statistics.view` :

- totaux de la période : quantité sortie, nombre de sorties (bons), articles différents, bénéficiaires ;
- **classement dynamique** des articles les plus sortis, au choix **par quantité** ou **par nombre de
  sorties** : les deux indicateurs sont toujours affichés séparément (un bon de 50 rames n'équivaut
  pas à 50 bons d'une rame) ;
- consommables les plus sortis (par nombre de sorties) ;
- consommation par département, direction, unité, service ;
- bénéficiaires ayant reçu le plus d'articles ;
- évolution de la consommation sur les 15 jours se terminant à la fin de la période ;
- **consommation en forte hausse** : consommables dont la quantité sortie sur la période dépasse d'au
  moins N % (50 par défaut) celle de la période précédente de même durée, avec un minimum de
  M unités (10 par défaut) ; un article sans consommation antérieure apparaît comme « nouvelle
  demande ». La couverture estimée (jours de stock au rythme actuel) est affichée en rouge sous
  15 jours. Les seuils sont ceux de la règle d'alerte « Forte consommation » (paramétrable).

API : `GET /api/analytics/consumption?period=...`.
