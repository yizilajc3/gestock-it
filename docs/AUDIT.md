# Journal d'audit

## Ce qui est tracé

Chaque entrée enregistre : identifiant, nom, email et rôle de l'utilisateur (figés au moment de
l'action), action, type d'opération (catégorie), description, article concerné, quantité avant et
après, référence du mouvement, motif, données précédentes et nouvelles (modifications), date et
heure, adresse IP et navigateur.

| Domaine | Opérations |
|---|---|
| Authentification | connexion, échec de connexion (email inconnu, mauvais mot de passe, compte verrouillé ou désactivé), déconnexion (manuelle, inactivité, réutilisation de jeton), changement de mot de passe |
| Utilisateurs | création, modification (dont changement de rôle), désactivation, réactivation, réinitialisation du mot de passe |
| Organisation, référentiels, articles | création, modification (avant / après), activation, désactivation, suppression |
| Mouvements | entrée, sortie, régularisation, annulation : une ligne par article avec stock avant / après |
| Paramètres | paramètres généraux, configuration email, règles d'alerte, exécutions manuelles, emails de test |

Les mots de passe, jetons et secrets ne sont jamais écrits dans le journal.

## Immuabilité

- La base de données refuse toute modification, suppression ou vidage (`TRUNCATE`) du journal
  (triggers MariaDB et table de garde, testés) : même un Super Administrateur ou un accès direct à l'API ne peut
  pas altérer une entrée.
- L'API n'expose **aucune** route d'écriture sur le journal.
- Une correction de stock passe obligatoirement par une **régularisation justifiée**, elle-même tracée.

## Écrans (menu Audit)

| Écran | Contenu |
|---|---|
| Journal des opérations | toutes les entrées ; filtres action, type d'opération, utilisateur, période, recherche |
| Historique des connexions | catégorie Authentification + synthèse (connexions et échecs sur 24 h et 7 jours) |
| Historique des modifications | créations, modifications, activations, suppressions, paramètres, annulations |

Un clic sur une ligne ouvre le détail complet, avec la **comparaison champ par champ** des données
avant / après (champs modifiés surlignés). L'export du journal (Excel / PDF) est décrit dans
[RAPPORTS.md](RAPPORTS.md).

Consultation : tous les rôles (`audit.view`). Aucun rôle ne peut le modifier.

## API

| Méthode | Route |
|---|---|
| GET | `/api/audit?view=operations|connexions|modifications&search&action=A,B&category&userId&articleId&movementRef&ip&from&to&page&pageSize` |
| GET | `/api/audit/:id` |
| GET | `/api/audit/actors` (auteurs présents dans le journal) |
| GET | `/api/audit/stats` (connexions et échecs récents) |
