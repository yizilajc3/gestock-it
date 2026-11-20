import { Router } from 'express';
import { z } from 'zod';
import type { AuditAction, AuditCategory, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import { idParam, optionalUuid } from '../../utils/schemas';

/**
 * Consultation du journal d'audit (lecture seule : il n'existe AUCUNE route
 * d'écriture, et la base refuse UPDATE/DELETE/TRUNCATE par trigger).
 */
export const auditRouter = Router();

const ACTIONS = [
  'CONNEXION', 'DECONNEXION', 'ECHEC_CONNEXION', 'CHANGEMENT_MOT_DE_PASSE', 'CREATION', 'MODIFICATION', 'ACTIVATION',
  'DESACTIVATION', 'SUPPRESSION', 'ENTREE_STOCK', 'SORTIE_STOCK', 'REGULARISATION', 'ANNULATION', 'MODIFICATION_PARAMETRES',
  'EXPORT', 'ENVOI_EMAIL',
] as const satisfies readonly AuditAction[];
const CATEGORIES = [
  'AUTHENTIFICATION', 'UTILISATEUR', 'ORGANISATION', 'REFERENTIEL', 'ARTICLE', 'MOUVEMENT', 'ALERTE', 'PARAMETRE', 'RAPPORT', 'SYSTEME',
] as const satisfies readonly AuditCategory[];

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
  from: z.coerce.date({ message: 'Date de début invalide' }).optional(),
  to: z.coerce.date({ message: 'Date de fin invalide' }).optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export function auditWhere(q: z.infer<typeof auditQuery>): Prisma.AuditLogWhereInput {
  const to = q.to && q.to.getUTCHours() === 0 && q.to.getUTCMinutes() === 0 ? new Date(q.to.getTime() + 86_400_000 - 1) : q.to;
  return {
    AND: [
      VIEWS[q.view],
      {
        action: q.action ? { in: q.action } : undefined,
        category: q.category ? { in: q.category } : undefined,
        userId: q.userId,
        articleId: q.articleId,
        movementRef: q.movementRef ? { contains: q.movementRef, mode: 'insensitive' } : undefined,
        ipAddress: q.ip ? { contains: q.ip } : undefined,
        createdAt: q.from || to ? { gte: q.from, lte: to } : undefined,
        OR: q.search
          ? [
              { description: { contains: q.search, mode: 'insensitive' } },
              { userName: { contains: q.search, mode: 'insensitive' } },
              { userEmail: { contains: q.search, mode: 'insensitive' } },
              { reason: { contains: q.search, mode: 'insensitive' } },
              { movementRef: { contains: q.search, mode: 'insensitive' } },
              { entityId: q.search },
            ]
          : undefined,
      },
    ],
  };
}

export const auditInclude = {
  article: { select: { id: true, code: true, designation: true } },
} satisfies Prisma.AuditLogInclude;

auditRouter.get('/', requirePermission('audit.view'), async (req, res) => {
  const q = auditQuery.parse(req.query);
  const where = auditWhere(q);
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
