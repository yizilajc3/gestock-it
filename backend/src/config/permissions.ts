import type { RoleCode } from '@prisma/client';

/**
 * Catalogue des permissions de GESTOCK IT et matrice par rôle.
 * Source unique : utilisée par le seed (tables permissions / role_permissions)
 * et par le middleware RBAC de l'API (phase 3).
 *
 * Règle d'or : l'ADMINISTRATEUR n'a QUE des permissions de consultation.
 */
export const PERMISSIONS = {
  // Tableau de bord & statistiques
  DASHBOARD_VIEW: { code: 'dashboard.view', module: 'Tableau de bord', description: 'Consulter le tableau de bord' },
  STATISTICS_VIEW: { code: 'statistics.view', module: 'Statistiques', description: 'Consulter les statistiques de consommation' },

  // Articles
  ARTICLES_VIEW: { code: 'articles.view', module: 'Articles', description: 'Consulter les articles' },
  ARTICLES_CREATE: { code: 'articles.create', module: 'Articles', description: 'Créer des articles' },
  ARTICLES_UPDATE: { code: 'articles.update', module: 'Articles', description: 'Modifier les fiches articles' },
  ARTICLES_DEACTIVATE: { code: 'articles.deactivate', module: 'Articles', description: 'Activer / désactiver des articles' },

  // Référentiels
  REFERENTIALS_VIEW: { code: 'referentials.view', module: 'Référentiels', description: 'Consulter catégories, marques, unités, fournisseurs et emplacements' },
  CATEGORIES_MANAGE: { code: 'categories.manage', module: 'Référentiels', description: 'Gérer les catégories' },
  UNITS_OF_MEASURE_MANAGE: { code: 'units_of_measure.manage', module: 'Référentiels', description: 'Gérer les unités de mesure' },
  BRANDS_MANAGE: { code: 'brands.manage', module: 'Référentiels', description: 'Gérer les marques' },
  SUPPLIERS_MANAGE: { code: 'suppliers.manage', module: 'Référentiels', description: 'Gérer les fournisseurs' },
  STORAGE_LOCATIONS_MANAGE: { code: 'storage_locations.manage', module: 'Référentiels', description: 'Gérer les emplacements de stockage' },

  // Stock & mouvements
  STOCK_VIEW: { code: 'stock.view', module: 'Stock', description: "Consulter l'état du stock" },
  MOVEMENTS_VIEW: { code: 'movements.view', module: 'Mouvements', description: 'Consulter les entrées, sorties et l’historique' },
  ENTRIES_CREATE: { code: 'entries.create', module: 'Mouvements', description: 'Enregistrer des entrées de stock' },
  EXITS_CREATE: { code: 'exits.create', module: 'Mouvements', description: 'Enregistrer des sorties de stock' },
  ADJUSTMENTS_CREATE: { code: 'adjustments.create', module: 'Mouvements', description: 'Effectuer des inventaires et régularisations' },
  TRANSFERS_CREATE: { code: 'transfers.create', module: 'Mouvements', description: 'Transférer du stock entre emplacements' },
  MOVEMENTS_CANCEL: { code: 'movements.cancel', module: 'Mouvements', description: 'Annuler un mouvement (avec justification)' },
  ALLOCATIONS_MANAGE: { code: 'allocations.manage', module: 'Affectations', description: "Gérer le plan d'affectation (prévu par département)" },
  VOUCHERS_VIEW: { code: 'vouchers.view', module: 'Mouvements', description: "Consulter et télécharger les bons d'entrée et de sortie" },

  // Organisation
  ORGANIZATION_VIEW: { code: 'organization.view', module: 'Organisation', description: 'Consulter départements, unités et services' },
  ORGANIZATION_MANAGE: { code: 'organization.manage', module: 'Organisation', description: 'Gérer départements, unités et services' },
  BENEFICIARIES_VIEW: { code: 'beneficiaries.view', module: 'Organisation', description: 'Consulter les bénéficiaires' },
  BENEFICIARIES_MANAGE: { code: 'beneficiaries.manage', module: 'Organisation', description: 'Gérer les bénéficiaires' },

  // Rapports
  REPORTS_VIEW: { code: 'reports.view', module: 'Rapports', description: 'Consulter les rapports' },
  REPORTS_EXPORT: { code: 'reports.export', module: 'Rapports', description: 'Exporter les rapports (PDF, Excel)' },

  // Alertes & notifications
  ALERTS_VIEW: { code: 'alerts.view', module: 'Alertes', description: 'Consulter les alertes' },
  ALERTS_CONFIGURE: { code: 'alerts.configure', module: 'Alertes', description: "Configurer les seuils et règles d'alerte" },
  NOTIFICATIONS_VIEW: { code: 'notifications.view', module: 'Alertes', description: 'Consulter ses notifications' },

  // Licences d'applications
  LICENSES_VIEW: { code: 'licenses.view', module: 'Licences', description: 'Consulter le registre des licences et leurs attributions' },
  LICENSES_MANAGE: { code: 'licenses.manage', module: 'Licences', description: 'Gérer les licences et leurs attributions' },
  LICENSES_KEYS: { code: 'licenses.keys', module: 'Licences', description: 'Afficher les clés de licence (consultation tracée)' },

  // Audit
  AUDIT_VIEW: { code: 'audit.view', module: 'Audit', description: "Consulter les journaux d'audit" },

  // Administration
  USERS_VIEW: { code: 'users.view', module: 'Administration', description: 'Consulter les utilisateurs' },
  USERS_MANAGE: { code: 'users.manage', module: 'Administration', description: 'Créer, modifier et désactiver des utilisateurs' },
  ROLES_MANAGE: { code: 'roles.manage', module: 'Administration', description: 'Attribuer les rôles et gérer les permissions' },
  SETTINGS_MANAGE: { code: 'settings.manage', module: 'Administration', description: 'Modifier les paramètres généraux' },
  EMAIL_MANAGE: { code: 'email.manage', module: 'Administration', description: 'Configurer les paramètres email' },
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export type PermissionCode = (typeof PERMISSIONS)[PermissionKey]['code'];

const ALL = Object.values(PERMISSIONS).map((p) => p.code) as PermissionCode[];

/** Permissions de consultation communes à tous les rôles. */
const READ_ONLY: PermissionCode[] = [
  'dashboard.view',
  'statistics.view',
  'articles.view',
  'referentials.view',
  'stock.view',
  'movements.view',
  'vouchers.view',
  'organization.view',
  'beneficiaries.view',
  'reports.view',
  'reports.export',
  'alerts.view',
  'notifications.view',
  'audit.view',
  'licenses.view',
];

export const ROLE_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  /** Tous les droits. */
  SUPER_ADMIN: ALL,
  /** Consultation uniquement : aucune permission d'écriture. */
  ADMIN: READ_ONLY,
  /** Responsable opérationnel du stock. */
  GESMAT: [
    ...READ_ONLY,
    'articles.create',
    'articles.update',
    'articles.deactivate',
    'brands.manage',
    'suppliers.manage',
    'storage_locations.manage',
    'entries.create',
    'exits.create',
    'adjustments.create',
    'transfers.create',
    'movements.cancel',
    'beneficiaries.manage',
    'allocations.manage',
    'licenses.manage',
    'licenses.keys',
  ],
};

export const ROLE_LABELS: Record<RoleCode, { name: string; description: string }> = {
  SUPER_ADMIN: {
    name: 'Super Administrateur',
    description: "Tous les droits : utilisateurs, rôles, configuration, organisation et référentiels.",
  },
  ADMIN: {
    name: 'Administrateur',
    description: 'Consultation uniquement : tableau de bord, stocks, mouvements, rapports et audits.',
  },
  GESMAT: {
    name: 'Gestionnaire des matériels (GESMAT)',
    description: 'Responsable opérationnel du stock : articles, entrées, sorties, fournisseurs, inventaires.',
  },
};
