import { Prisma, type Budget } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { budgetCodes, budgetParam } from '../../utils/budget';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { assertBudget } from '../access/access';
import { allocationIndicator } from '../allocations/allocations.service';
import { writeAudit } from '../audit/audit.service';
import { unitCosts } from '../stock/valuation';

/**
 * Achats : une commande fournisseur porte des lignes (article, quantité, prix) reçues par
 * un ou plusieurs bons d'entrée. Tant qu'elle est ouverte, son avancement se calcule des
 * réceptions validées : en attente, partielle, reçue. On la solde (reste non livré) ou on
 * l'annule (rien reçu). Le réapprovisionnement propose quoi commander.
 */

const money = z.coerce.number({ message: 'Prix invalide' }).min(0, 'Le prix ne peut pas être négatif').max(1_000_000_000).multipleOf(0.01, 'Deux décimales maximum');
export const createOrderSchema = z.object({
  budget: budgetParam,
  supplierId: z.uuid('Choisissez le fournisseur'),
  expectedDate: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide'), z.literal(''), z.null()]).optional()
    .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null)),
  reference: optionalText(100, 'La référence'),
  note: optionalText(2000, 'La note'),
  lines: z.array(z.object({
    articleId: z.uuid('Article invalide'),
    quantity: z.coerce.number().int('Quantité entière').positive('Quantité supérieure à zéro').max(1_000_000),
    unitPrice: money.optional().nullable(),
  })).min(1, 'Ajoutez au moins un article').max(200)
    .refine((ls) => new Set(ls.map((l) => l.articleId)).size === ls.length, { message: 'Un même article ne figure qu’une fois par commande' }),
});
export const closeOrderSchema = z.object({ reason: z.string().trim().min(5, 'Indiquez le motif (5 caractères au moins)').max(1000) });
export const listOrdersQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  supplierId: optionalUuid,
  state: z.enum(['EN_COURS', 'RECUE', 'SOLDEE', 'ANNULEE', 'TOUS']).default('EN_COURS'),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const userRef = { select: { id: true, firstName: true, lastName: true } } as const;
const orderInclude = {
  supplier: { select: { id: true, code: true, name: true } },
  createdBy: userRef,
  closedBy: userRef,
  lines: { include: { article: { select: { id: true, code: true, designation: true, unitOfMeasure: { select: { abbreviation: true } } } } }, orderBy: { article: { designation: 'asc' } } },
} satisfies Prisma.PurchaseOrderInclude;
type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

/** Quantités reçues par commande et par article (bons d'entrée validés). */
async function receivedBy(orderIds: string[]) {
  if (!orderIds.length) return new Map<string, number>();
  const rows = await prisma.$queryRaw<{ order_id: string; article_id: string; qty: unknown }[]>`
    SELECT m.purchase_order_id AS order_id, i.article_id, SUM(i.quantity) AS qty
      FROM stock_movement_items i JOIN stock_movements m ON m.id = i.movement_id
     WHERE m.status = 'VALIDE' AND m.purchase_order_id IN (${Prisma.join(orderIds)})
     GROUP BY m.purchase_order_id, i.article_id`;
  return new Map(rows.map((r) => [`${r.order_id}|${r.article_id}`, Number(r.qty)]));
}

function present(o: OrderRow, received: Map<string, number>) {
  const lines = o.lines.map((l) => {
    const got = received.get(`${o.id}|${l.articleId}`) ?? 0;
    const price = l.unitPrice === null ? null : Number(l.unitPrice);
    return { ...l, unitPrice: price, received: got, remaining: Math.max(0, l.quantity - got), amount: price === null ? null : Math.round(price * l.quantity * 100) / 100 };
  });
  const ordered = lines.reduce((s, l) => s + l.quantity, 0);
  const got = lines.reduce((s, l) => s + Math.min(l.received, l.quantity), 0);
  const state = o.status === 'SOLDEE' ? 'SOLDEE' : o.status === 'ANNULEE' ? 'ANNULEE' : got >= ordered ? 'RECUE' : got > 0 ? 'PARTIELLE' : 'EN_ATTENTE';
  return {
    ...o, lines, state,
    totals: { ordered, received: got, remaining: ordered - got, amount: Math.round(lines.reduce((s, l) => s + (l.amount ?? 0), 0) * 100) / 100, rate: ordered ? Math.round((got * 1000) / ordered) / 10 : 0 },
  };
}

async function getRow(id: string) {
  const o = await prisma.purchaseOrder.findUnique({ where: { id }, include: orderInclude });
  if (!o) throw AppError.notFound('Commande introuvable');
  return o;
}

export async function getOrder(id: string, user: Pick<AuthUser, 'budgets'>) {
  const o = await getRow(id);
  assertBudget(user, o.budget);
  const receipts = await prisma.stockMovement.findMany({
    where: { purchaseOrderId: id }, orderBy: { movementDate: 'asc' },
    select: { id: true, number: true, status: true, movementDate: true, invoiceNumber: true, items: { select: { articleId: true, quantity: true } } },
  });
  return { ...present(o, await receivedBy([id])), receipts };
}

export async function listOrders(q: z.infer<typeof listOrdersQuery>) {
  const where: Prisma.PurchaseOrderWhereInput = {
    budget: q.budget, supplierId: q.supplierId,
    status: q.state === 'SOLDEE' ? 'SOLDEE' : q.state === 'ANNULEE' ? 'ANNULEE' : q.state === 'TOUS' ? undefined : 'OUVERTE',
    OR: q.search ? [{ number: { contains: q.search } }, { reference: { contains: q.search } }, { supplier: { name: { contains: q.search } } }] : undefined,
  };
  // « En cours » et « reçues » sont des commandes ouvertes : l'avancement les distingue
  const all = await prisma.purchaseOrder.findMany({ where, include: orderInclude, orderBy: [{ orderDate: 'desc' }, { number: 'desc' }] });
  const received = await receivedBy(all.map((o) => o.id));
  let rows = all.map((o) => present(o, received));
  if (q.state === 'EN_COURS') rows = rows.filter((o) => o.state === 'EN_ATTENTE' || o.state === 'PARTIELLE');
  if (q.state === 'RECUE') rows = rows.filter((o) => o.state === 'RECUE');
  const { skip, take } = paginate(q.page, q.pageSize);
  return { data: rows.slice(skip, skip + take), meta: pageMeta(q.page, q.pageSize, rows.length) };
}

export async function createOrder(input: z.infer<typeof createOrderSchema>, actor: AuthUser, client: ClientInfo) {
  const supplier = await prisma.supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier || supplier.status !== 'ACTIF') throw AppError.badRequest('Fournisseur introuvable ou désactivé');
  const articles = await prisma.article.findMany({ where: { id: { in: input.lines.map((l) => l.articleId) } }, select: { id: true, code: true, status: true, budget: true } });
  if (articles.length !== input.lines.length) throw AppError.badRequest('Article introuvable');
  const inactive = articles.filter((a) => a.status !== 'ACTIF');
  if (inactive.length) throw AppError.badRequest(`Article(s) désactivé(s) : ${inactive.map((a) => a.code).join(', ')}`);
  const budget: Budget = input.budget ?? articles[0].budget;
  const other = articles.filter((a) => a.budget !== budget);
  if (other.length) throw new AppError(400, `Une commande ne mélange pas les budgets : ${other.map((a) => a.code).join(', ')}`, 'BUDGET_MIXTE');
  assertBudget(actor, budget);

  const prefix = `BC-${(await budgetCodes())[budget]}`;
  const now = new Date();
  const order = await prisma.$transaction(async (tx) => {
    const [{ n }] = await tx.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number(${prefix}, ${now}) AS n`;
    const o = await tx.purchaseOrder.create({
      data: {
        number: n, budget, supplierId: supplier.id, orderDate: now, expectedDate: input.expectedDate, reference: input.reference, note: input.note,
        createdById: actor.id,
        lines: { create: input.lines.map((l) => ({ articleId: l.articleId, quantity: l.quantity, unitPrice: l.unitPrice ?? null })) },
      },
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'MOUVEMENT',
      description: `Commande ${o.number} à ${supplier.name} : ${input.lines.length} article(s), ${input.lines.reduce((s, l) => s + l.quantity, 0)} unité(s)`,
      entityType: 'PurchaseOrder', entityId: o.id, movementRef: o.number,
    }, tx);
    return o;
  });
  return getOrder(order.id, actor);
}

async function closeWith(id: string, status: 'SOLDEE' | 'ANNULEE', reason: string, actor: AuthUser, client: ClientInfo) {
  const o = await getRow(id);
  assertBudget(actor, o.budget);
  if (o.status !== 'OUVERTE') throw AppError.conflict(`La commande ${o.number} est déjà ${o.status === 'SOLDEE' ? 'soldée' : 'annulée'}`);
  const received = await receivedBy([id]);
  const got = [...received.values()].reduce((s, n) => s + n, 0);
  if (status === 'ANNULEE' && got > 0) throw AppError.conflict(`La commande ${o.number} a déjà été en partie reçue : soldez-la plutôt que de l'annuler`);
  await prisma.$transaction(async (tx) => {
    await tx.purchaseOrder.update({ where: { id }, data: { status, closedAt: new Date(), closedById: actor.id, closedReason: reason } });
    await writeAudit({
      actor, client, action: status === 'ANNULEE' ? 'ANNULATION' : 'MODIFICATION', category: 'MOUVEMENT', reason,
      description: `Commande ${o.number} ${status === 'ANNULEE' ? 'annulée' : 'soldée (reste non livré abandonné)'}`,
      entityType: 'PurchaseOrder', entityId: id, movementRef: o.number,
    }, tx);
  });
  return getOrder(id, actor);
}
export const closeOrder = (id: string, reason: string, actor: AuthUser, client: ClientInfo) => closeWith(id, 'SOLDEE', reason, actor, client);
export const cancelOrder = (id: string, reason: string, actor: AuthUser, client: ClientInfo) => closeWith(id, 'ANNULEE', reason, actor, client);

/**
 * Contrôle d'une réception rattachée à une commande : commande ouverte, même fournisseur
 * et même budget, articles commandés, pas plus que le reste à recevoir. Le prix de la
 * commande est repris quand la ligne n'en porte pas.
 */
export async function prepareReceipt<L extends { articleId: string; quantity: number; unitPrice?: number | null }>(orderId: string, supplierId: string, lines: L[]) {
  const o = await getRow(orderId);
  if (o.status !== 'OUVERTE') throw AppError.conflict(`La commande ${o.number} est ${o.status === 'SOLDEE' ? 'soldée' : 'annulée'} : elle ne se réceptionne plus`);
  if (o.supplierId !== supplierId) throw AppError.badRequest(`La commande ${o.number} est passée à ${o.supplier.name} : choisissez ce fournisseur`);
  const received = await receivedBy([orderId]);
  const problems: string[] = [];
  const out = lines.map((l) => {
    const line = o.lines.find((x) => x.articleId === l.articleId);
    if (!line) { problems.push('un article absent de la commande'); return l; }
    const remaining = line.quantity - (received.get(`${orderId}|${l.articleId}`) ?? 0);
    if (l.quantity > remaining) problems.push(`${line.article.code} : ${l.quantity} reçu(s) pour ${Math.max(0, remaining)} restant(s)`);
    return { ...l, unitPrice: l.unitPrice ?? (line.unitPrice === null ? null : Number(line.unitPrice)) };
  });
  if (problems.length) throw new AppError(400, `Réception non conforme à la commande ${o.number} : ${problems.join(' ; ')}`, 'RECEPTION_NON_CONFORME');
  return { order: o, lines: out };
}

/**
 * Réapprovisionnement d'un budget : articles sous leur seuil minimum, ou dont le plan
 * d'affectation de l'exercice demande plus que le disponible, déduction faite de ce qui
 * est déjà commandé et non reçu. Quantité suggérée = de quoi revenir à deux fois le seuil
 * minimum, ou couvrir le plan, le plus grand des deux.
 */
export async function replenishment(budget: Budget) {
  const year = new Date().getFullYear();
  const [articles, open, plan, costs] = await Promise.all([
    prisma.article.findMany({
      where: { status: 'ACTIF', budget },
      select: { id: true, code: true, designation: true, minThreshold: true, criticalThreshold: true, unitOfMeasure: { select: { abbreviation: true } }, defaultSupplier: { select: { id: true, name: true } }, balance: { select: { quantity: true } } },
    }),
    prisma.purchaseOrder.findMany({ where: { status: 'OUVERTE', budget }, include: { lines: true } }),
    allocationIndicator({ year, budget, departmentId: undefined }),
    unitCosts({ budget }),
  ]);
  const received = await receivedBy(open.map((o) => o.id));
  const onOrder = new Map<string, number>();
  for (const o of open) for (const l of o.lines) {
    const rest = Math.max(0, l.quantity - (received.get(`${o.id}|${l.articleId}`) ?? 0));
    onOrder.set(l.articleId, (onOrder.get(l.articleId) ?? 0) + rest);
  }
  const planRemaining = new Map<string, number>();
  for (const d of plan.byDepartment) for (const l of d.items) planRemaining.set(l.articleId, (planRemaining.get(l.articleId) ?? 0) + l.remaining);

  return articles.flatMap((a) => {
    const available = a.balance?.quantity ?? 0;
    const pending = onOrder.get(a.id) ?? 0;
    const needPlan = planRemaining.get(a.id) ?? 0;
    const target = Math.max(a.minThreshold * 2, needPlan);
    const suggested = Math.max(0, target - available - pending);
    const reason = available <= a.minThreshold ? (available <= 0 ? 'RUPTURE' : 'SEUIL') : needPlan > available ? 'PLAN' : null;
    if (!reason || suggested <= 0) return [];
    return [{
      articleId: a.id, code: a.code, designation: a.designation, unit: a.unitOfMeasure.abbreviation,
      available, minThreshold: a.minThreshold, onOrder: pending, planRemaining: needPlan, suggested, reason,
      supplier: a.defaultSupplier, unitCost: costs.get(a.id) ?? null,
    }];
  }).sort((x, y) => x.available - y.available || x.designation.localeCompare(y.designation, 'fr'));
}
