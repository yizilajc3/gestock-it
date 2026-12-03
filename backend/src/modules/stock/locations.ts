import { Prisma, type Budget } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { budgetParam } from '../../utils/budget';
import { optionalUuid } from '../../utils/schemas';
import { writeAudit } from '../audit/audit.service';

/**
 * Stock par emplacement. Les soldes (stock_location_balances) sont tenus par les
 * triggers de la base ; ce module ne fait que les lire et choisir l'emplacement
 * d'une ligne : celui de la ligne, sinon celui du bon, sinon celui de l'article,
 * sinon l'emplacement par défaut.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Emplacement par défaut (reçoit le stock des articles sans emplacement attitré). */
export async function defaultLocation(db: Db = prisma) {
  const loc = await db.storageLocation.findFirst({ where: { isDefault: true }, select: { id: true, name: true, status: true }, orderBy: { createdAt: 'asc' } });
  if (!loc) throw new AppError(409, "Aucun emplacement par défaut : définissez-en un dans Référentiels › Emplacements", 'EMPLACEMENT_REQUIS');
  return loc;
}

/** Les emplacements choisis explicitement doivent exister et être actifs. */
export async function assertActiveLocations(ids: (string | undefined | null)[]) {
  const wanted = [...new Set(ids.filter((v): v is string => !!v))];
  if (!wanted.length) return new Map<string, string>();
  const rows = await prisma.storageLocation.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, status: true } });
  if (rows.length !== wanted.length) throw AppError.badRequest('Emplacement introuvable');
  const inactive = rows.filter((r) => r.status !== 'ACTIF');
  if (inactive.length) throw AppError.badRequest(`Emplacement désactivé : ${inactive.map((r) => r.name).join(', ')}`);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/**
 * Emplacement effectif de chaque ligne (articleId → locationId).
 * Les emplacements explicites (ligne ou bon) sont contrôlés : actifs.
 */
export async function resolveLineLocations(
  lines: { articleId: string; locationId?: string | null }[],
  headerLocationId: string | undefined | null,
  homeOf: (articleId: string) => string | null,
) {
  await assertActiveLocations([headerLocationId, ...lines.map((l) => l.locationId)]);
  const needsDefault = lines.some((l) => !l.locationId && !headerLocationId && !homeOf(l.articleId));
  const fallback = needsDefault ? (await defaultLocation()).id : null;
  return new Map(lines.map((l) => [l.articleId, (l.locationId || headerLocationId || homeOf(l.articleId) || fallback)!]));
}

/** Stock verrouillé (FOR UPDATE) de couples article / emplacement, dans une transaction. */
export async function lockLocationStock(tx: Prisma.TransactionClient, pairs: { articleId: string; locationId: string }[]) {
  if (!pairs.length) return { get: (_a: string, _l: string) => 0 };
  const sorted = [...pairs].sort((a, b) => a.articleId.localeCompare(b.articleId) || a.locationId.localeCompare(b.locationId));
  const rows = await tx.$queryRaw<{ article_id: string; location_id: string; quantity: number }[]>`
    SELECT article_id, location_id, quantity FROM stock_location_balances
     WHERE (article_id, location_id) IN (${Prisma.join(sorted.map((p) => Prisma.sql`(${p.articleId}, ${p.locationId})`))})
     ORDER BY article_id, location_id
     FOR UPDATE`;
  const map = new Map(rows.map((r) => [`${r.article_id}|${r.location_id}`, Number(r.quantity)]));
  return { get: (articleId: string, locationId: string) => map.get(`${articleId}|${locationId}`) ?? 0 };
}

/** Répartition du stock d'un article par emplacement (fiche article). */
export async function articleLocations(articleId: string) {
  const rows = await prisma.stockLocationBalance.findMany({
    where: { articleId, quantity: { gt: 0 } },
    select: { quantity: true, updatedAt: true, location: { select: { id: true, name: true, status: true, isDefault: true } } },
    orderBy: { location: { name: 'asc' } },
  });
  return rows.map((r) => ({ ...r.location, quantity: r.quantity, updatedAt: r.updatedAt }));
}

export const locationStockQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  locationId: optionalUuid,
  /** Afficher aussi les lignes à zéro */
  withEmpty: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

/** État du stock par emplacement : une ligne par article et emplacement, plus un résumé par emplacement. */
export async function locationStock(q: z.infer<typeof locationStockQuery>) {
  const where: Prisma.StockLocationBalanceWhereInput = {
    locationId: q.locationId,
    quantity: q.withEmpty ? undefined : { gt: 0 },
    article: {
      budget: q.budget,
      AND: q.search ? q.search.split(/\s+/).filter(Boolean).map((t) => ({ OR: [{ designation: { contains: t } }, { reference: { contains: t } }] })) : undefined,
    },
  };
  const [total, rows, summary, locations] = await Promise.all([
    prisma.stockLocationBalance.count({ where }),
    prisma.stockLocationBalance.findMany({
      where,
      select: {
        quantity: true, updatedAt: true,
        location: { select: { id: true, name: true, status: true, isDefault: true } },
        article: {
          select: {
            id: true, designation: true, reference: true, nature: true, budget: true, status: true,
            category: { select: { name: true } }, unitOfMeasure: { select: { abbreviation: true } },
            storageLocationId: true, balance: { select: { quantity: true } },
          },
        },
      },
      orderBy: [{ location: { name: 'asc' } }, { article: { designation: 'asc' } }],
      ...paginate(q.page, q.pageSize),
    }),
    prisma.stockLocationBalance.groupBy({
      by: ['locationId'],
      where: { quantity: { gt: 0 }, article: { budget: q.budget } },
      _sum: { quantity: true },
      _count: { articleId: true },
    }),
    prisma.storageLocation.findMany({ select: { id: true, name: true, status: true, isDefault: true }, orderBy: { name: 'asc' } }),
  ]);
  const byLoc = new Map(summary.map((s) => [s.locationId, s]));
  return {
    data: rows.map((r) => ({
      location: r.location,
      article: { ...r.article, totalQuantity: r.article.balance?.quantity ?? 0, balance: undefined },
      quantity: r.quantity,
      updatedAt: r.updatedAt,
    })),
    meta: pageMeta(q.page, q.pageSize, total),
    locations: locations
      .map((l) => ({ ...l, articles: byLoc.get(l.id)?._count.articleId ?? 0, quantity: byLoc.get(l.id)?._sum.quantity ?? 0 }))
      .filter((l) => l.status === 'ACTIF' || l.quantity > 0),
  };
}

/** Stock total détenu par un emplacement (contrôle avant désactivation / suppression). */
export async function stockHeldAt(locationId: string, budget?: Budget) {
  const r = await prisma.stockLocationBalance.aggregate({ where: { locationId, quantity: { gt: 0 }, article: { budget } }, _sum: { quantity: true }, _count: { articleId: true } });
  return { quantity: r._sum.quantity ?? 0, articles: r._count.articleId };
}

/** Change l'emplacement par défaut (un seul à la fois). */
export async function setDefaultLocation(id: string, actor: AuthUser, client: ClientInfo) {
  const loc = await prisma.storageLocation.findUnique({ where: { id } });
  if (!loc) throw AppError.notFound('Emplacement introuvable');
  if (loc.status !== 'ACTIF') throw AppError.badRequest('Un emplacement désactivé ne peut pas être l’emplacement par défaut');
  if (loc.isDefault) return loc;
  const before = await prisma.storageLocation.findFirst({ where: { isDefault: true }, select: { name: true } });
  return prisma.$transaction(async (tx) => {
    await tx.storageLocation.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    const after = await tx.storageLocation.update({ where: { id }, data: { isDefault: true } });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'REFERENTIEL',
      description: `Emplacement par défaut : ${loc.name}${before ? ` (au lieu de ${before.name})` : ''}`,
      entityType: 'StorageLocation', entityId: id, oldData: { defaut: before?.name ?? null }, newData: { defaut: loc.name },
    }, tx);
    return after;
  });
}
