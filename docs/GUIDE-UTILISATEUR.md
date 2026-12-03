# Guide utilisateur GESTOCK IT

## 1. Rôles

| Rôle | Ce qu'il peut faire |
|---|---|
| **Super Administrateur** | Tout : utilisateurs, paramètres, configuration email, organisation, référentiels, articles, mouvements |
| **Gestionnaire des matériels (GESMAT)** | Articles, marques, fournisseurs, emplacements, bénéficiaires ; entrées, sorties, régularisations et annulations ; consultation de tout le reste |
| **Administrateur** | **Consultation uniquement** : tableau de bord, stocks, mouvements, bons, rapports (avec exports PDF / Excel), alertes et audit. Aucune modification possible |

Le menu n'affiche que les écrans autorisés. Les droits sont aussi contrôlés par le serveur : un bouton absent ne peut pas être contourné.

## 2. Connexion et compte

- Connectez-vous avec votre adresse email. À la **première connexion**, choisissez un mot de passe personnel : 10 caractères minimum, avec une majuscule, une minuscule et un chiffre.
- Après **5 tentatives erronées**, la connexion est bloquée 1 minute, puis de plus en plus longtemps (2, 4, 8 minutes, 15 au plus) à chaque nouvel échec. Une réinitialisation du mot de passe par un Super Administrateur le déverrouille aussitôt.
- Sans activité pendant 30 minutes (durée réglable), la session se ferme d'elle-même.
- **Mot de passe oublié** : demandez à un Super Administrateur de le réinitialiser. Vous devrez le changer à la connexion suivante.
- Barre supérieure : thème clair ou sombre ; menu du compte pour changer son mot de passe ou se déconnecter.

## 3. Tableau de bord

Il montre les indicateurs de la période choisie (aujourd'hui, semaine, mois, 15 ou 30 derniers jours, ou dates personnalisées) :

- articles en stock, quantités entrées et sorties, ruptures et stocks faibles ;
- évolution des entrées et sorties ;
- articles les plus consommés, consommation par département, répartition par catégorie ;
- articles à réapprovisionner.

Chaque graphique peut être affiché sous forme de tableau. Cliquer sur un indicateur d'alerte ouvre la liste correspondante.

## 4. Préparer les données (Super Administrateur, puis GESMAT)

1. **Organisation** : départements › unités › services. Chaque niveau dépend du précédent.
2. **Bénéficiaires** : agents qui reçoivent du matériel (nom, postnom, prénom et rattachement ; pas de matricule).
3. **Référentiels** : catégories (nature par défaut : consommable ou durable), unités de mesure, marques, fournisseurs, emplacements.
4. **Articles** :
   - La désignation identifie l'article : elle doit être unique dans son budget.
   - Le **stock initial** n'est plus modifiable après la création. Toute correction passe par une régularisation.
   - Le **seuil minimum** déclenche l'alerte « stock faible » ; le **seuil critique** la met en évidence.
   - Un article qui n'est plus utilisé se **désactive** : il ne se supprime pas, son historique est conservé.

## 5. Mouvements de stock (GESMAT, Super Administrateur)

Un mouvement validé n'est **jamais modifié ni supprimé**. Il peut seulement être annulé, avec un motif d'au moins 10 caractères. L'annulation remet le stock à son état antérieur et reste visible dans l'historique.

### Entrée de stock (réception)

**Mouvements › Entrées de stock › Nouvelle entrée** :

1. Indiquez le fournisseur, le numéro de facture ou de bon de livraison, la date et une observation éventuelle.
2. Ajoutez les lignes (article, quantité, prix unitaire facultatif). La recherche d'article se fait par la désignation.
3. Joignez la pièce justificative si besoin (PDF, JPEG ou PNG).
4. Validez. Le bon d'entrée `BE-AAAA-00001` est créé et disponible en PDF.

### Sortie de stock

**Mouvements › Sorties de stock › Nouvelle sortie** :

1. Choisissez le bénéficiaire : son rattachement (département, unité, service) est repris automatiquement et reste modifiable.
2. Indiquez le motif, puis les articles et quantités. Le stock disponible s'affiche sur chaque ligne et une sortie supérieure au stock est refusée.
3. Validez. Le bon de sortie `BS-AAAA-00001` est créé, à imprimer et à faire signer.

### Régularisation et inventaire

**Mouvements › Régularisations** : correction d'écart (casse, perte, erreur de saisie) avec une justification obligatoire.

En mode **inventaire**, saisissez la quantité comptée : l'écart avec le stock théorique est calculé automatiquement. Le bon porte le préfixe `RG`.

### Bons et historique

- **Bons d'entrée / Bons de sortie** : liste des bons. « Bon PDF » ouvre le document imprimable.
- **Historique des mouvements** : tous les mouvements, avec filtres (type, période, article, bénéficiaire, état) et export.

### Emplacements et transferts

- Chaque bon peut indiquer un emplacement (magasin de réception, magasin de sortie, emplacement inventorié). Sans choix, chaque article utilise son emplacement habituel, sinon l'emplacement par défaut.
- Une sortie est refusée si le magasin choisi n'a pas assez de stock, même si d'autres magasins en ont : faites d'abord un **transfert**.
- **Transferts** : choisissez l'origine, la destination et les articles. Le stock total ne change pas. Un transfert s'annule avec un motif, tant que la destination n'a pas utilisé ce stock. Le bouton **Bon PDF** de la fiche du transfert imprime le bon (origine, destination, articles, signatures de remise et de réception).
- **Situations › Stock par emplacement** : quantités par magasin ; la fiche article montre aussi la répartition.

## 6. Alertes et notifications

- **Stock faible** : disponible inférieur ou égal au seuil minimum. **Rupture** : stock à zéro. **Forte consommation** : sorties des 15 derniers jours nettement supérieures à celles des 15 jours précédents.
- Les alertes sont créées et clôturées **automatiquement** : une entrée qui remonte le stock ferme l'alerte.
- La cloche affiche les notifications non lues. Les destinataires configurés reçoivent aussi un email.
- Un **rapport de consommation** est produit automatiquement tous les 15 jours (le 1ᵉʳ et le 16 du mois), envoyé par email et consultable dans **Rapports › Rapports périodiques**.

## 7. Rapports et exports

| Rapport | Contenu |
|---|---|
| État du stock | Pour chaque article : stock initial, entrées, sorties, régularisations, stock final, à une date ou sur une période |
| Articles les plus consommés | Classement par quantité sortie |
| Consommation par département / par service | Répartition des sorties |
| Historique des mouvements | Liste filtrable |
| Rapports périodiques | Rapports automatiques des 15 jours |

Le bouton **Exporter** produit un fichier **PDF** (à imprimer) ou **Excel** (à retraiter), avec les filtres affichés à l'écran.

## 8. Journal d'audit (consultation)

Toutes les opérations sont enregistrées et **ne peuvent pas être effacées** : connexions, créations, modifications (valeurs avant et après), mouvements, annulations, changements de paramètres. Le journal peut être filtré par utilisateur, catégorie, action et période, et exporté.

## 9. Administration (Super Administrateur)

- **Utilisateurs** : créer un compte (rôle, mot de passe provisoire), le désactiver, réinitialiser son mot de passe (ce qui lève aussi un verrouillage). Un utilisateur désactivé ne peut plus se connecter, mais son historique est conservé.
- **Rôles et permissions** : matrice des droits de chaque rôle (consultation).
- **Paramètres généraux** : identité de l'organisation (imprimée sur les documents), préfixes des bons, fuseau horaire, durée d'inactivité, règles d'alerte et leur fréquence.
- **Configuration email** : serveur SMTP, expéditeur, destinataires des alertes, email de test.

## 10. Bonnes pratiques

- Enregistrez chaque mouvement **le jour même**, avec sa pièce justificative.
- Faites un **inventaire** régulier (mensuel ou trimestriel) et régularisez les écarts constatés.
- Ne partagez jamais un compte : le journal d'audit attribue chaque opération à son auteur.
- Vérifiez les alertes de rupture et de stock faible pour anticiper les commandes.
