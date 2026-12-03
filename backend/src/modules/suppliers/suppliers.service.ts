import { Prisma, type Budget, type MovementType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/AppError';
import { budgetParam } from '../../utils/budget';
import { pageMeta, paginate, paginationSchema } from '../../utils/pagination';
import { stockStateOf } from '../articles/articles.service';

/**
 * Fiche fournisseur : les articles qui le concernent dans l'espace (BI / BE) et tous
 * leurs mouvements. Un article concerne le fournisseur s'il en est le fournisseur
 * habituel, ou s'il en a déjà été livré (entrée validée ou annulée de ce fournisseur).
 */

export const supplierOverviewQuery = z.object({ budget: budgetParam });

export const supplierMovementsQuery = paginationSchema.extend({
  budget: budgetParam,
  /** LIVRAISONS = entrées de ce fournisseur ; les autres valeurs filtrent par type de bon */
  type: z.enum(['LIVRAISONS', 'ENTREE', 'SORTIE', 'REGULARISATION']).optional(),
  articleId: z.string().uuid('Article invalide').optional(),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

async function getSupplier(id: string) {
  const s = await prisma.supplier.findUnique({ where: { id } });
  if (!s) throw AppError.notFound('Fournisseur introuvable');
  return s;
}

/** Condition « article concerné par ce fournisseur ». */
const concerns = (supplierId: string, budget?: Budget): Prisma.ArticleWhereInput => ({
  ...(budget ? { budget } : {}),
  OR: [{ defaultSupplierId: supplierId }, { movementItems: { some: { movement: { supplierId, type: 'ENTREE' } } } }],
});

interface DeliveryRow { article_id: string; qty: unknown; value: unknown; deliveries: bigint; first: Date | null; last: Date | null }

export async function supplierOverview(id: string, q: z.infer<typeof supplierOverviewQuery>) {
  const supplier = await getSupplier(id);
  const [articles, otherSpace, deliveries, vouchers] = await Promise.all([
    prisma.article.findMany({
      where: concerns(id, q.budget),
      orderBy: { designation: 'asc' },
      select: {
        id: true, code: true, designation: true, reference: true, budget: true, status: true, defaultSupplierId: true,
        minThreshold: true, criticalThreshold: true,
        category: { select: { name: true } },
        unitOfMeasure: { select: { abbreviation: true } },
        balance: { select: { quantity: true, lastMovementAt: true } },
      },
    }),
    q.budget
      ? prisma.article.count({ where: concerns(id, q.budget === 'INVESTISSEMENT' ? 'EXPLOITATION' : 'INVESTISSEMENT') })
      : Promise.resolve(0),
    // Livraisons validées de ce fournisseur, par article de l'espace
    prisma.$queryRaw<DeliveryRow[]>`
      SELECT i.article_id, SUM(i.quantity) AS qty, SUM(i.quantity * COALESCE(i.unit_price, 0)) AS value,
             COUNT(DISTINCT m.id) AS deliveries, MIN(m.movement_date) AS first, MAX(m.movement_date) AS last
      FROM stock_movement_items i
      JOIN stock_movements m ON m.id = i.movement_id
      JOIN articles a ON a.id = i.article_id
      WHERE m.supplier_id = ${id} AND m.type = 'ENTREE' AND m.status = 'VALIDE'
        ${q.budget ? Prisma.sql`AND a.budget = ${q.budget}` : Prisma.empty}
      GROUP BY i.article_id`,
    // Bons d'entrée validés (un bon peut porter plusieurs articles)
    prisma.stockMovement.count({
      where: { supplierId: id, type: 'ENTREE', status: 'VALIDE', items: { some: { article: q.budget ? { budget: q.budget } : {} } } },
    }),
  ]);

  const byArticle = new Map(deliveries.map((d) => [d.article_id, d]));
  const rows = articles.map((a) => {
    const d = byArticle.get(a.id);
    const quantity = a.balance?.quantity ?? 0;
    return {
      id: a.id, code: a.code, designation: a.designation, reference: a.reference, budget: a.budget, status: a.status,
      category: a.category.name, unit: a.unitOfMeasure.abbreviation,
      isDefaultSupplier: a.defaultSupplierId === id,
      quantity, stockState: stockStateOf(quantity, a.minThreshold, a.criticalThreshold),
      receivedQty: Number(d?.qty ?? 0),
      receivedValue: Number(d?.value ?? 0),
      deliveries: Number(d?.deliveries ?? 0),
      lastDelivery: d?.last ?? null,
      lastMovementAt: a.balance?.lastMovementAt ?? null,
    };
  });
  const dates = deliveries.flatMap((d) => [d.first, d.last]).filter((x): x is Date => !!x).map((x) => x.getTime());

  return {
    supplier,
    articles: rows,
    summary: {
      articles: rows.length,
      defaultFor: rows.filter((r) => r.isDefaultSupplier).length,
      vouchers,
      receivedQty: rows.reduce((n, r) => n + r.receivedQty, 0),
      receivedValue: Math.round(rows.reduce((n, r) => n + r.receivedValue, 0) * 100) / 100,
      firstDelivery: dates.length ? new Date(Math.min(...dates)) : null,
      lastDelivery: dates.length ? new Date(Math.max(...dates)) : null,
      otherSpaceArticles: otherSpace,
    },
  };
}

/** Tous les mouvements (entrées, sorties, régularisations) des articles du fournisseur. */
export async function supplierMovements(id: string, q: z.infer<typeof supplierMovementsQuery>) {
  await getSupplier(id);
  const movement: Prisma.StockMovementWhereInput =
    q.type === 'LIVRAISONS' ? { type: 'ENTREE', supplierId: id } : q.type ? { type: q.type as MovementType } : {};
  const where: Prisma.StockMovementItemWhereInput = {
    article: concerns(id, q.budget),
    ...(q.articleId ? { articleId: q.articleId } : {}),
    movement,
  };
  const [total, lines] = await Promise.all([
    prisma.stockMovementItem.count({ where }),
    prisma.stockMovementItem.findMany({
      where,
      orderBy: [{ movement: { movementDate: 'desc' } }, { createdAt: 'desc' }],
      ...paginate(q.page, q.pageSize),
      select: {
        id: true, direction: true, quantity: true, unitPrice: true, stockBefore: true, stockAfter: true,
        article: { select: { id: true, code: true, designation: true, unitOfMeasure: { select: { abbreviation: true } } } },
        movement: {
          select: {
            id: true, number: true, type: true, status: true, movementDate: true, reason: true, invoiceNumber: true,
            supplier: { select: { id: true, name: true } },
            beneficiary: { select: { lastName: true, firstName: true, matricule: true } },
            service: { select: { name: true } },
            department: { select: { name: true } },
          },
        },
      },
    }),
  ]);
  return {
    data: lines.map((l) => ({ ...l, unitPrice: l.unitPrice === null ? null : Number(l.unitPrice) })),
    meta: pageMeta(q.page, q.pageSize, total),
  };
}
