import { Router } from 'express';
import { z } from 'zod';
import type { AuditAction, AuditCategory, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import { idParam, optionalUuid } from '../../utils/schemas';
import { localDateParam, localDayRange } from '../../utils/localDays';

/**
 * Consultation du journal d'audit (lecture seule : il n'existe AUCUNE route
 * d'écriture, et la base refuse UPDATE/DELETE/TRUNCATE par trigger).
 */
export const auditRouter = Router();

const ACTIONS = [
  'CONNEXION', 'DECONNEXION', 'ECHEC_CONNEXION', 'CHANGEMENT_MOT_DE_PASSE', 'CREATION', 'MODIFICATION', 'ACTIVATION',
  'DESACTIVATION', 'SUPPRESSION', 'ENTREE_STOCK', 'SORTIE_STOCK', 'REGULARISATION', 'ANNULATION', 'MODIFICATION_PARAMETRES',
  'EXPORT', 'ENVOI_EMAIL', 'CONSULTATION', 'TRANSFERT',
] as const satisfies readonly AuditAction[];
const CATEGORIES = [
  'AUTHENTIFICATION', 'UTILISATEUR', 'ORGANISATION', 'REFERENTIEL', 'ARTICLE', 'MOUVEMENT', 'ALERTE', 'PARAMETRE', 'RAPPORT', 'SYSTEME', 'AFFECTATION', 'LICENCE',
] as const satisfies readonly AuditCategory[];

/** Libellés affichés (mêmes que l'écran du journal d'audit), utilisés par les exports. */
export const ACTION_LABELS: Record<AuditAction, string> = {
  CONNEXION: 'Connexion', DECONNEXION: 'Déconnexion', ECHEC_CONNEXION: 'Échec de connexion', CHANGEMENT_MOT_DE_PASSE: 'Mot de passe',
  CREATION: 'Création', MODIFICATION: 'Modification', ACTIVATION: 'Activation', DESACTIVATION: 'Désactivation', SUPPRESSION: 'Suppression',
  ENTREE_STOCK: 'Entrée de stock', SORTIE_STOCK: 'Sortie de stock', REGULARISATION: 'Régularisation', ANNULATION: 'Annulation',
  MODIFICATION_PARAMETRES: 'Paramètres', EXPORT: 'Export', ENVOI_EMAIL: 'Envoi email', CONSULTATION: 'Consultation', TRANSFERT: 'Transfert',
};
export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  AUTHENTIFICATION: 'Authentification', UTILISATEUR: 'Utilisateurs', ORGANISATION: 'Organisation', REFERENTIEL: 'Référentiels',
  ARTICLE: 'Articles', MOUVEMENT: 'Mouvements', ALERTE: 'Alertes', PARAMETRE: 'Paramètres', RAPPORT: 'Rapports', SYSTEME: 'Système', AFFECTATION: 'Affectations', LICENCE: 'Licences',
};

/** Vues prédéfinies des écrans d'audit. */
const VIEWS = {
  operations: {},
  connexions: { category: 'AUTHENTIFICATION' },
  modifications: {
    action: { in: ['CREATION', 'MODIFICATION', 'ACTIVATION', 'DESACTIVATION', 'SUPPRESSION', 'MODIFICATION_PARAMETRES', 'ANNULATION'] },
  },
} satisfies Record<string, Prisma.AuditLogWhereInput>;

const csv = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.enum(values)).optional());

export const auditQuery = paginationSchema.extend({
  view: z.enum(['operations', 'connexions', 'modifications']).default('operations'),
  search: searchParam,
  action: csv(ACTIONS),
  category: csv(CATEGORIES),
  userId: optionalUuid,
  articleId: optionalUuid,
  movementRef: z.string().trim().max(30).optional(),
  ip: z.string().trim().max(64).optional(),
  /** Journées locales de l'organisation, bornes incluses */
  from: localDateParam('début'),
  to: localDateParam('fin'),
  order: z.enum(['asc', 'desc']).default('desc'),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export async function auditWhere(q: z.infer<typeof auditQuery>): Promise<Prisma.AuditLogWhereInput> {
  const createdAt = await localDayRange(q.from, q.to);
  return {
    AND: [
      VIEWS[q.view],
      {
        action: q.action ? { in: q.action } : undefined,
        category: q.category ? { in: q.category } : undefined,
        userId: q.userId,
        articleId: q.articleId,
        movementRef: q.movementRef ? { contains: q.movementRef } : undefined,
        ipAddress: q.ip ? { contains: q.ip } : undefined,
        createdAt,
        OR: q.search
          ? [
              { description: { contains: q.search } },
              { userName: { contains: q.search } },
              { userEmail: { contains: q.search } },
              { reason: { contains: q.search } },
              { movementRef: { contains: q.search } },
              { entityId: q.search },
            ]
          : undefined,
      },
    ],
  };
}

export const auditInclude = {
  article: { select: { id: true, designation: true } },
} satisfies Prisma.AuditLogInclude;

auditRouter.get('/', requirePermission('audit.view'), async (req, res) => {
  const q = auditQuery.parse(req.query);
  const where = await auditWhere(q);
  const [total, data] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, include: auditInclude, orderBy: [{ createdAt: q.order }, { id: q.order }], ...paginate(q.page, q.pageSize) }),
  ]);
  res.json({ success: true, data, meta: pageMeta(q.page, q.pageSize, total) });
});

/** Utilisateurs apparaissant dans le journal (filtre « auteur »), y compris les comptes désactivés. */
auditRouter.get('/actors', requirePermission('audit.view'), async (_req, res) => {
  const rows = await prisma.auditLog.groupBy({
    by: ['userId', 'userName', 'userEmail', 'userRole'],
    where: { userId: { not: null } },
    _count: { _all: true },
    orderBy: { userName: 'asc' },
  });
  // Un même utilisateur peut apparaître sous plusieurs noms (renommage) : on garde le plus fréquent
  const byId = new Map<string, { id: string; name: string; email: string | null; role: string | null; count: number }>();
  for (const r of rows) {
    const prev = byId.get(r.userId!);
    if (!prev || r._count._all > prev.count) byId.set(r.userId!, { id: r.userId!, name: r.userName ?? '', email: r.userEmail, role: r.userRole, count: r._count._all });
  }
  res.json({ success: true, data: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)) });
});

/** Synthèse des connexions (24 h / 7 jours) pour l'écran Historique des connexions. */
auditRouter.get('/stats', requirePermission('audit.view'), async (_req, res) => {
  const since = (h: number) => new Date(Date.now() - h * 3600_000);
  const count = (action: AuditAction, hours: number) => prisma.auditLog.count({ where: { action, createdAt: { gte: since(hours) } } });
  const [logins24, failures24, logins7, failures7, total] = await Promise.all([
    count('CONNEXION', 24), count('ECHEC_CONNEXION', 24), count('CONNEXION', 168), count('ECHEC_CONNEXION', 168), prisma.auditLog.count(),
  ]);
  res.json({ success: true, data: { logins24, failures24, logins7, failures7, total } });
});

auditRouter.get('/:id', requirePermission('audit.view'), async (req, res) => {
  const log = await prisma.auditLog.findUnique({ where: { id: idParam.parse(req.params).id }, include: auditInclude });
  if (!log) throw AppError.notFound("Entrée du journal d'audit introuvable");
  res.json({ success: true, data: log });
});
