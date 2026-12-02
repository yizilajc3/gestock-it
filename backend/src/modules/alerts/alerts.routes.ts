import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import { idParam } from '../../utils/schemas';
import { budgetParam } from '../../utils/budget';

export const alertsRouter = Router();

const listQuery = paginationSchema.extend({
  type: z.enum(['STOCK_FAIBLE', 'RUPTURE', 'FORTE_CONSOMMATION']).optional(),
  status: z.enum(['ACTIVE', 'RESOLUE']).optional(),
  search: searchParam,
  budget: budgetParam,
});

/** Journal des alertes (hors rapports périodiques), avec le stock actuel de l'article. */
alertsRouter.get('/', requirePermission('alerts.view'), async (req, res) => {
  const q = listQuery.parse(req.query);
  const where: Prisma.AlertLogWhereInput = {
    type: q.type ?? { not: 'RAPPORT_PERIODIQUE' },
    status: q.status,
    article: q.search || q.budget
      ? { budget: q.budget, OR: q.search ? [{ code: { contains: q.search } }, { designation: { contains: q.search } }] : undefined }
      : undefined,
  };
  const [total, data] = await prisma.$transaction([
    prisma.alertLog.count({ where }),
    prisma.alertLog.findMany({
      where,
      orderBy: [{ status: 'asc' }, { triggeredAt: 'desc' }],
      include: {
        article: {
          select: {
            id: true, code: true, designation: true, minThreshold: true, criticalThreshold: true,
            unitOfMeasure: { select: { abbreviation: true } }, balance: { select: { quantity: true } },
            defaultSupplier: { select: { name: true } },
          },
        },
      },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ success: true, data, meta: pageMeta(q.page, q.pageSize, total) });
});

/** Nombre d'alertes ouvertes par type (badges du menu). */
alertsRouter.get('/summary', requirePermission('alerts.view'), async (req, res) => {
  const budget = budgetParam.parse(req.query.budget);
  const rows = await prisma.alertLog.groupBy({
    by: ['type'],
    where: { status: 'ACTIVE', type: { not: 'RAPPORT_PERIODIQUE' }, OR: budget ? [{ article: { budget } }, { license: { budget } }] : undefined },
    _count: { _all: true },
  });
  const summary = { STOCK_FAIBLE: 0, RUPTURE: 0, FORTE_CONSOMMATION: 0, LICENCE_EXPIRATION: 0 } as Record<string, number>;
  rows.forEach((r) => (summary[r.type] = r._count._all));
  res.json({ success: true, data: summary });
});

/** Rapports périodiques générés (sans le contenu détaillé). */
alertsRouter.get('/reports', requirePermission('reports.view'), async (req, res) => {
  const q = paginationSchema.parse(req.query);
  const where: Prisma.AlertLogWhereInput = { type: 'RAPPORT_PERIODIQUE' };
  const [total, data] = await prisma.$transaction([
    prisma.alertLog.count({ where }),
    prisma.alertLog.findMany({
      where, orderBy: { triggeredAt: 'desc' }, ...paginate(q.page, q.pageSize),
      select: { id: true, title: true, message: true, triggeredAt: true, emailSentAt: true, emailError: true, dedupKey: true },
    }),
  ]);
  res.json({ success: true, data, meta: pageMeta(q.page, q.pageSize, total) });
});

alertsRouter.get('/reports/:id', requirePermission('reports.view'), async (req, res) => {
  const report = await prisma.alertLog.findFirst({ where: { id: idParam.parse(req.params).id, type: 'RAPPORT_PERIODIQUE' } });
  if (!report) throw AppError.notFound('Rapport introuvable');
  res.json({ success: true, data: report });
});
