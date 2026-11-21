# Alertes, notifications et emails

## Types d'alertes

| Type | Condition | Déclenchement |
|---|---|---|
| **Stock faible** | 0 < disponible ≤ seuil minimum | après chaque mouvement, annulation, création ou modification d'article, et toutes les 30 min |
| **Rupture** | disponible = 0 | idem, toutes les 15 min |
| **Forte consommation** | consommable dont les sorties des N derniers jours (15) dépassent de X % (50) celles des N jours précédents, avec au moins M unités (10) | chaque jour à 7 h |
| **Rapport périodique** | rapport de consommation des 15 jours écoulés | le 1er et le 16 du mois à 7 h (tous les 15 jours) |

Fréquences, seuils, activation, canal (application / email) et destinataires supplémentaires se
règlent dans **Administration > Paramètres généraux > Règles d'alerte** (Super Administrateur).
Un bouton « Exécuter maintenant » lance immédiatement un contrôle ou la génération du rapport.

## Anti-doublon

- Une alerte est identifiée par une clé (`RUPTURE:<article>`, `STOCK_FAIBLE:<article>`,
  `FORTE_CONSOMMATION:<article>`). Tant qu'elle est **ouverte**, la clé est unique en base
  (`alert_logs.open_key`) : ni les contrôles répétés ni deux contrôles simultanés ne créent de
  doublon, donc aucune notification ni email n'est renvoyé.
- Quand la condition disparaît (réapprovisionnement, seuil abaissé, article désactivé), l'alerte est
  **résolue automatiquement** ; elle sera redéclenchée si la situation se reproduit.
- Passage de « stock faible » à « rupture » : la première est résolue, la seconde ouverte.
- Rapport périodique : un seul rapport par période (clé `RAPPORT:<début>_<fin>`).

## Diffusion

- **Dans l'application** : notification pour chaque utilisateur actif ayant la permission
  `alerts.view` (tous les rôles) ; plusieurs alertes du même type sont regroupées. Cloche dans la
  barre supérieure (nombre de non lues, rafraîchi chaque minute), page **Notifications**.
- **Par email** : un récapitulatif HTML par type d'alerte, envoyé aux destinataires de la
  configuration email (+ destinataires propres à la règle). L'envoi se fait en arrière-plan : un
  serveur SMTP lent ne ralentit jamais une sortie. Le résultat est conservé sur l'alerte
  (« Envoyé » ou raison du non-envoi, visible dans les écrans d'alertes).
  L'email part après un **délai de stabilisation de 5 secondes** (`ALERT_EMAIL_DELAY_MS`) : une
  alerte résolue entre-temps (sortie annulée, entrée saisie juste après) n'est pas envoyée et
  porte la mention « Alerte résolue avant l'envoi ».

## Rapport périodique

Contenu : quantités sorties et nombre de bons, articles les plus sortis, départements concernés,
articles en rupture, articles en stock faible, **recommandations de réapprovisionnement**.

Quantité conseillée = de quoi revenir au double du seuil minimum, ou couvrir 30 jours au rythme de
consommation observé si c'est davantage.

Consultation : **Rapports > Rapports périodiques** ; envoi par email aux destinataires configurés.

## Configuration email (Super Administrateur)

Serveur SMTP, port, SSL/TLS ou STARTTLS, identifiant, mot de passe, expéditeur, destinataires.

- Le mot de passe SMTP est **chiffré en base** (AES-256-GCM, clé `SETTINGS_ENCRYPTION_KEY`) et n'est
  jamais renvoyé par l'API ni écrit dans le journal d'audit.
- Bouton « Envoyer un email de test ».
- `MAIL_TRANSPORT=json` : mode démonstration, aucun email réel n'est envoyé.

## Tâches planifiées

`node-cron`, une tâche par règle active, dans le fuseau `app.timezone`, rechargées à chaque
modification d'une règle. Une tâche ne s'exécute jamais deux fois en parallèle. Désactivables avec
`JOBS_ENABLED=false` (désactivées pendant les tests).

## API

| Méthode | Route | Permission |
|---|---|---|
| GET | `/api/alerts?type&status&search` | `alerts.view` |
| GET | `/api/alerts/summary` | `alerts.view` |
| GET | `/api/alerts/reports`, `/api/alerts/reports/:id` | `reports.view` |
| GET | `/api/notifications?unread=true` | `notifications.view` |
| PATCH | `/api/notifications/:id/read` · POST `/api/notifications/read-all` | `notifications.view` (ses propres notifications) |
| GET | `/api/settings/general` | connecté |
| PUT | `/api/settings/general` | `settings.manage` |
| GET / PUT | `/api/settings/email` · POST `/api/settings/email/test` | `email.manage` |
| GET | `/api/settings/alert-rules` | `alerts.view` |
| PATCH | `/api/settings/alert-rules/:type` · POST `/:type/run` | `alerts.configure` |
