import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { localDayRange } from '../../utils/localDays';
import { budgetCodes, ofBudget } from '../../utils/budget';
import { writeAudit } from '../audit/audit.service';
import { getSetting } from '../settings/settings.service';
import { assertBudget } from '../access/access';
import { assertOpenDate } from '../settings/exercise';
import { lockLocationStock } from '../stock/locations';
import type { listTransfersQuery, transferSchema } from './transfers.schemas';

/**
 * Transferts de stock entre emplacements. Le stock total ne change pas : seule la
 * répartition par emplacement bouge. Les triggers de la base appliquent chaque ligne
 * (et refusent un stock d'origine insuffisant) ; l'annulation renvoie le stock.
 */

const userRef = { select: { id: true, firstName: true, lastName: true, email: true } } as const;
const locRef = { select: { id: true, name: true } } as const;

export const transferInclude = {
  fromLocation: locRef,
  toLocation: locRef,
  createdBy: userRef,
  cancelledBy: userRef,
  items: {
    orderBy: { article: { designation: 'asc' } },
    include: {
      article: { select: { id: true, designation: true, reference: true, nature: true, budget: true, unitOfMeasure: { select: { abbreviation: true, name: true } } } },
    },
  },
} satisfies Prisma.StockTransferInclude;

type TransferFull = Prisma.StockTransferGetPayload<{ include: typeof transferInclude }>;
const present = (t: TransferFull) => ({ ...t, totals: { lines: t.items.length, quantity: t.items.reduce((s, i) => s + i.quantity, 0) } });

export async function createTransfer(input: z.infer<typeof transferSchema>, actor: AuthUser, client: ClientInfo) {
  const ids = input.lines.map((l) => l.articleId);
  const articles = await prisma.article.findMany({ where: { id: { in: ids } }, select: { id: true, designation: true, budget: true, status: true } });
  if (articles.length !== ids.length) throw AppError.badRequest(`${ids.length - articles.length} article(s) introuvable(s)`);
  const byId = new Map(articles.map((a) => [a.id, a]));

  const budget = input.budget ?? articles[0].budget;
  const others = articles.filter((a) => a.budget !== budget);
  if (others.length) {
    throw new AppError(400, `Article(s) hors ${ofBudget(budget).replace('du ', '')} : ${others.map((a) => a.designation).join(', ')}. Faites un transfert par budget`, 'BUDGET_MIXTE');
  }
  assertBudget(actor, budget);
  const date = input.transferDate ?? new Date();
  await assertOpenDate(date, 'un nouveau transfert daté de cet exercice');

  const locations = await prisma.storageLocation.findMany({ where: { id: { in: [input.fromLocationId, input.toLocationId] } }, select: { id: true, name: true, status: true } });
  const from = locations.find((l) => l.id === input.fromLocationId);
  const to = locations.find((l) => l.id === input.toLocationId);
  if (!from || !to) throw AppError.badRequest('Emplacement introuvable');
  // L'origine peut être désactivée (on vide un emplacement), pas la destination
  if (to.status !== 'ACTIF') throw AppError.badRequest(`L'emplacement « ${to.name} » est désactivé : il ne peut plus recevoir de stock`);

  const prefix = `${await getSetting('documents.transferPrefix')}-${(await budgetCodes())[budget]}`;
  const sorted = [...input.lines].sort((a, b) => a.articleId.localeCompare(b.articleId));

  const created = await prisma.$transaction(
    async (tx) => {
      // Même ordre de verrous que les mouvements : soldes totaux, puis emplacements
      await tx.$queryRaw`SELECT article_id FROM stock_balances WHERE article_id IN (${Prisma.join(sorted.map((l) => l.articleId))}) ORDER BY article_id FOR UPDATE`;
      const here = await lockLocationStock(tx, sorted.map((l) => ({ articleId: l.articleId, locationId: from.id })));
      const short = sorted
        .filter((l) => here.get(l.articleId, from.id) < l.quantity)
        .map((l) => ({ articleId: l.articleId, designation: byId.get(l.articleId)!.designation, disponible: here.get(l.articleId, from.id), demande: l.quantity }));
      if (short.length) {
        throw new AppError(
          409,
          `Stock insuffisant à ${from.name} : ${short.map((s) => `${s.designation} (disponible ${s.disponible}, demandé ${s.demande})`).join(' ; ')}`,
          'STOCK_INSUFFISANT',
          { lignes: short },
        );
      }

      const [{ n }] = await tx.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number(${prefix}, ${date}) AS n`;
      const t = await tx.stockTransfer.create({
        data: {
          number: n, budget, transferDate: date, fromLocationId: from.id, toLocationId: to.id,
          reason: input.reason, observation: input.observation, createdById: actor.id,
          items: { create: sorted.map((l) => ({ articleId: l.articleId, quantity: l.quantity, observation: l.observation ?? null })) },
        },
        include: transferInclude,
      });
      for (const item of t.items) {
        await writeAudit({
          actor, client, action: 'TRANSFERT', category: 'MOUVEMENT',
          description: `Transfert ${t.number} : ${item.quantity} ${item.article.unitOfMeasure.abbreviation} - ${item.article.designation}, de ${from.name} vers ${to.name}`,
          entityType: 'StockTransfer', entityId: t.id, articleId: item.articleId,
          movementRef: t.number, reason: t.reason ?? undefined,
          oldData: { [from.name]: item.fromBefore, [to.name]: item.toBefore },
          newData: { [from.name]: item.fromBefore - item.quantity, [to.name]: item.toBefore + item.quantity },
        }, tx);
      }
      return t;
    },
    { timeout: 20_000 },
  );
  return getTransfer(created.id);
}

export async function getTransfer(id: string) {
  const t = await prisma.stockTransfer.findUnique({ where: { id }, include: transferInclude });
  if (!t) throw AppError.notFound('Transfert introuvable');
  return present(t);
}

export async function listTransfers(q: z.infer<typeof listTransfersQuery>) {
  const where: Prisma.StockTransferWhereInput = {
    budget: q.budget,
    status: q.status,
    transferDate: await localDayRange(q.from, q.to),
    OR: q.locationId ? [{ fromLocationId: q.locationId }, { toLocationId: q.locationId }] : undefined,
    items: q.articleId ? { some: { articleId: q.articleId } } : undefined,
    AND: q.search
      ? [{ OR: [
          { number: { contains: q.search } },
          { reason: { contains: q.search } },
          { items: { some: { article: { designation: { contains: q.search } } } } },
        ] }]
      : undefined,
  };
  const [total, rows] = await prisma.$transaction([
    prisma.stockTransfer.count({ where }),
    prisma.stockTransfer.findMany({ where, include: transferInclude, orderBy: [{ transferDate: q.order }, { number: q.order }], ...paginate(q.page, q.pageSize) }),
  ]);
  return { data: rows.map(present), meta: pageMeta(q.page, q.pageSize, total) };
}

/** Annulation tracée : le trigger renvoie le stock à l'origine (ou refuse s'il a déjà été utilisé). */
export async function cancelTransfer(id: string, reason: string, actor: AuthUser, client: ClientInfo) {
  const t = await getTransfer(id);
  assertBudget(actor, t.budget);
  await assertOpenDate(new Date(t.transferDate), `l'annulation de ${t.number}`);
  if (t.status === 'ANNULE') throw AppError.conflict(`Le transfert ${t.number} est déjà annulé`);
  await prisma.$transaction(async (tx) => {
    await tx.stockTransfer.update({ where: { id }, data: { status: 'ANNULE', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: reason } });
    for (const item of t.items) {
      await writeAudit({
        actor, client, action: 'ANNULATION', category: 'MOUVEMENT', reason,
        description: `Annulation ${t.number} : ${item.quantity} ${item.article.unitOfMeasure.abbreviation} - ${item.article.designation} renvoyé(s) de ${t.toLocation.name} vers ${t.fromLocation.name}`,
        entityType: 'StockTransfer', entityId: id, articleId: item.articleId, movementRef: t.number,
      }, tx);
    }
  });
  return getTransfer(id);
}
