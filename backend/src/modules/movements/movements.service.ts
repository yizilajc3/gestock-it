import { Prisma, type Budget, type MovementType, type StockDirection } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { afterMovement } from '../alerts/alerts.service';
import { writeAudit } from '../audit/audit.service';
import { getSetting } from '../settings/settings.service';
import type { adjustmentSchema, entrySchema, exitSchema, listMovementsQuery } from './movements.schemas';
import { localDayRange } from '../../utils/localDays';
import { budgetCodes, ofBudget } from '../../utils/budget';
import { createExitAssignments, onMovementCancel } from '../equipment/equipment.service';
import { resolveTarget } from './targets';
import { assertBudget } from '../access/access';
import { assertOpenDate } from '../settings/exercise';
import { prepareReceipt } from '../purchases/purchases.service';
import { lockLocationStock, resolveLineLocations } from '../stock/locations';

const userRef = { select: { id: true, firstName: true, lastName: true, email: true } } as const;
const orgRef = { select: { id: true, name: true } } as const;

export const movementInclude = {
  supplier: { select: { id: true, name: true, contactPerson: true, phone: true } },
  beneficiary: { select: { id: true, matricule: true, lastName: true, middleName: true, firstName: true, jobTitle: true } },
  department: orgRef,
  unit: orgRef,
  service: orgRef,
  createdBy: userRef,
  cancelledBy: userRef,
  attachments: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true } },
  items: {
    orderBy: { article: { designation: 'asc' } },
    include: {
      location: { select: { id: true, name: true } },
      article: {
        select: {
          id: true, designation: true, reference: true, nature: true, budget: true,
          unitOfMeasure: { select: { abbreviation: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.StockMovementInclude;

export type MovementFull = Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>;

const LABELS: Record<MovementType, { name: string; the: string; action: 'ENTREE_STOCK' | 'SORTIE_STOCK' | 'REGULARISATION'; prefix: 'documents.entryPrefix' | 'documents.exitPrefix' | 'documents.adjustmentPrefix' }> = {
  ENTREE: { name: 'Entrée', the: "le bon d'entrée", action: 'ENTREE_STOCK', prefix: 'documents.entryPrefix' },
  SORTIE: { name: 'Sortie', the: 'le bon de sortie', action: 'SORTIE_STOCK', prefix: 'documents.exitPrefix' },
  REGULARISATION: { name: 'Régularisation', the: 'la régularisation', action: 'REGULARISATION', prefix: 'documents.adjustmentPrefix' },
};

/** Totaux d'un bon (quantité, valeur si prix renseignés). */
export function totalsOf(m: Pick<MovementFull, 'items'>) {
  const quantity = m.items.reduce((s, i) => s + i.quantity, 0);
  const priced = m.items.filter((i) => i.unitPrice !== null);
  const value = priced.reduce((s, i) => s + Number(i.unitPrice) * i.quantity, 0);
  return { lines: m.items.length, quantity, value: priced.length ? Math.round(value * 100) / 100 : null };
}

const present = (m: MovementFull) => ({ ...m, totals: totalsOf(m) });

// ---------------------------------------------------------------------------
// Validations communes
// ---------------------------------------------------------------------------

/** Les articles doivent exister et être actifs. Renvoie les articles indexés par id. */
async function loadArticles(ids: string[], allowInactive = false) {
  const articles = await prisma.article.findMany({
    where: { id: { in: ids } },
    select: { id: true, designation: true, status: true, budget: true, storageLocationId: true },
  });
  const byId = new Map(articles.map((a) => [a.id, a]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw AppError.badRequest(`${missing.length} article(s) introuvable(s)`);
  const inactive = allowInactive ? [] : articles.filter((a) => a.status !== 'ACTIF');
  if (inactive.length) {
    throw AppError.badRequest(`Article(s) désactivé(s) : ${inactive.map((a) => `${a.designation}`).join(', ')}`);
  }
  return byId;
}

/**
 * Budget du bon : tous ses articles doivent relever du même budget, et de celui
 * de l'espace de saisie s'il est indiqué. Message clair listant les articles en cause.
 */
function movementBudget(articles: Map<string, { designation: string; budget: Budget }>, requested?: Budget): Budget {
  const list = [...articles.values()];
  const budget = requested ?? list[0].budget;
  const others = list.filter((a) => a.budget !== budget);
  if (others.length) {
    const mixed = !requested;
    throw new AppError(
      400,
      mixed
        ? "Un bon ne peut pas mélanger des articles du budget d'investissement et du budget d'exploitation : faites un bon par budget"
        : `Article(s) hors ${ofBudget(budget).replace('du ', '')} : ${others.map((a) => `${a.designation}`).join(', ')}. Saisissez-les dans l'espace de leur budget`,
      'BUDGET_MIXTE',
    );
  }
  return budget;
}

async function linkAttachments(tx: Prisma.TransactionClient, ids: string[], movementId: string, actorId: string) {
  if (!ids.length) return;
  const { count } = await tx.attachment.updateMany({
    where: { id: { in: ids }, movementId: null, uploadedById: actorId },
    data: { movementId },
  });
  if (count !== ids.length) throw AppError.badRequest('Pièce justificative introuvable ou déjà rattachée à un autre bon');
}

interface LineInput { articleId: string; quantity: number; direction: StockDirection; unitPrice?: number | null; observation?: string | null; locationId?: string | null }

interface CreateOptions {
  /** Écritures liées au bon, dans sa transaction (affectations d'équipements...) */
  after?: (tx: Prisma.TransactionClient, created: MovementFull) => Promise<void>;
  /** Retour d'un équipement : accepté même si l'article a été désactivé depuis */
  allowInactiveArticles?: boolean;
  /** Emplacement du bon (réception, sortie) : à défaut, celui de chaque article */
  locationId?: string | null;
}

/**
 * Création transactionnelle d'un mouvement validé.
 *  - verrouille les soldes concernés (ordre fixe = pas d'interblocage) ;
 *  - pour une sortie, contrôle TOUTES les lignes et liste les ruptures dans un message clair,
 *    au niveau du stock total puis de l'emplacement de chaque ligne ;
 *  - le trigger MariaDB applique le stock et calcule stock avant/après (filet de sécurité) ;
 *  - une ligne d'audit par article.
 */
async function createMovement(
  type: MovementType,
  header: Omit<Prisma.StockMovementUncheckedCreateInput, 'number' | 'type' | 'createdById' | 'items' | 'movementDate'> & { movementDate?: Date },
  lines: LineInput[],
  attachmentIds: string[],
  actor: AuthUser,
  client: ClientInfo,
  options: CreateOptions = {},
) {
  const articles = await loadArticles(lines.map((l) => l.articleId), options.allowInactiveArticles);
  const budget = movementBudget(articles, header.budget ?? undefined);
  assertBudget(actor, budget);
  await assertOpenDate(header.movementDate ?? new Date(), 'un nouveau bon daté de cet exercice');
  const label = LABELS[type];
  // Série propre à chaque budget : BS-BI-2026-00001, BS-BE-2026-00001
  const prefix = `${await getSetting(label.prefix)}-${(await budgetCodes())[budget]}`;
  const sorted = [...lines].sort((a, b) => a.articleId.localeCompare(b.articleId));
  const date = header.movementDate ?? new Date();
  const where = await resolveLineLocations(lines, options.locationId, (id) => articles.get(id)?.storageLocationId ?? null);

  const movement = await prisma.$transaction(
    async (tx) => {
      // Verrou des soldes + contrôle de disponibilité (le client n'est jamais cru sur parole)
      const balances = await tx.$queryRaw<{ article_id: string; quantity: number }[]>`
        SELECT article_id, quantity FROM stock_balances
        WHERE article_id IN (${Prisma.join(sorted.map((l) => l.articleId))})
        ORDER BY article_id
        FOR UPDATE`;
      const stockOf = new Map(balances.map((b) => [b.article_id, b.quantity]));
      const shortages = sorted
        .filter((l) => l.direction === 'SORTANT' && (stockOf.get(l.articleId) ?? 0) < l.quantity)
        .map((l) => {
          const a = articles.get(l.articleId)!;
          return { articleId: a.id, designation: a.designation, disponible: stockOf.get(l.articleId) ?? 0, demande: l.quantity };
        });
      if (shortages.length) {
        throw new AppError(
          409,
          `Stock insuffisant : ${shortages.map((s) => `${s.designation} (disponible ${s.disponible}, demandé ${s.demande})`).join(' ; ')}`,
          'STOCK_INSUFFISANT',
          { lignes: shortages },
        );
      }
      // Puis le stock de l'emplacement d'où sort chaque ligne
      const outgoing = sorted.filter((l) => l.direction === 'SORTANT');
      const here = await lockLocationStock(tx, outgoing.map((l) => ({ articleId: l.articleId, locationId: where.get(l.articleId)! })));
      const placeShort = outgoing
        .filter((l) => here.get(l.articleId, where.get(l.articleId)!) < l.quantity)
        .map((l) => ({ articleId: l.articleId, designation: articles.get(l.articleId)!.designation, locationId: where.get(l.articleId)!, disponible: here.get(l.articleId, where.get(l.articleId)!), demande: l.quantity }));
      if (placeShort.length) {
        const names = new Map((await tx.storageLocation.findMany({ where: { id: { in: placeShort.map((s) => s.locationId) } }, select: { id: true, name: true } })).map((l) => [l.id, l.name]));
        throw new AppError(
          409,
          `Stock insuffisant à l'emplacement : ${placeShort.map((s) => `${s.designation} à ${names.get(s.locationId)} (disponible ${s.disponible}, demandé ${s.demande})`).join(' ; ')}. Choisissez un autre emplacement ou faites d'abord un transfert`,
          'STOCK_INSUFFISANT',
          { lignes: placeShort.map((s) => ({ ...s, emplacement: names.get(s.locationId) })) },
        );
      }

      const [{ n }] = await tx.$queryRaw<{ n: string }[]>`SELECT gestock_next_document_number(${prefix}, ${date}) AS n`;
      const created = await tx.stockMovement.create({
        data: {
          ...header,
          budget,
          movementDate: date,
          number: n,
          type,
          createdById: actor.id,
          items: {
            create: sorted.map((l) => ({
              articleId: l.articleId, quantity: l.quantity, direction: l.direction, locationId: where.get(l.articleId)!,
              unitPrice: l.unitPrice ?? null, observation: l.observation ?? null,
            })),
          },
        },
        include: movementInclude,
      });
      await linkAttachments(tx, attachmentIds, created.id, actor.id);
      await options.after?.(tx, created);

      for (const item of created.items) {
        await writeAudit({
          actor, client, action: label.action, category: 'MOUVEMENT',
          description: `${label.name} ${created.number} : ${item.direction === 'ENTRANT' ? '+' : '-'}${item.quantity} ${item.article.unitOfMeasure.abbreviation} - ${item.article.designation}${item.location ? ` (${item.location.name})` : ''}`,
          entityType: 'StockMovement', entityId: created.id, articleId: item.articleId,
          quantityBefore: item.stockBefore, quantityAfter: item.stockAfter,
          movementRef: created.number, reason: created.reason ?? undefined,
        }, tx);
      }
      return created;
    },
    { timeout: 20_000 },
  );

  // Seuils d'alerte (stock faible / rupture) réévalués pour les articles du bon
  await afterMovement(sorted.map((l) => l.articleId));
  return getMovement(movement.id);
}

// ---------------------------------------------------------------------------
// API publique
// ---------------------------------------------------------------------------

export async function createEntry(input: z.infer<typeof entrySchema>, actor: AuthUser, client: ClientInfo) {
  // Réception d'une commande : quantités contrôlées, prix repris de la commande au besoin
  if (input.purchaseOrderId) {
    const r = await prepareReceipt(input.purchaseOrderId, input.supplierId, input.lines);
    input = { ...input, budget: input.budget ?? r.order.budget, lines: r.lines };
  }
  // Valorisation : chaque ligne d'une réception porte son prix d'achat (paramétrable)
  if (await getSetting('stock.requireEntryPrice')) {
    const missing = input.lines.filter((l) => l.unitPrice === undefined || l.unitPrice === null).length;
    if (missing) throw new AppError(400, `Prix unitaire obligatoire : ${missing} ligne(s) sans prix. Il sert à valoriser le stock et à suivre les dépenses du budget`, 'PRIX_REQUIS');
  }
  const supplier = await prisma.supplier.findUnique({ where: { id: input.supplierId } });
  if (!supplier) throw AppError.badRequest('Fournisseur introuvable');
  if (supplier.status !== 'ACTIF') throw AppError.badRequest(`Le fournisseur « ${supplier.name} » est désactivé`);

  return createMovement(
    'ENTREE',
    { budget: input.budget, movementDate: input.movementDate, supplierId: supplier.id, invoiceNumber: input.invoiceNumber, observation: input.observation, purchaseOrderId: input.purchaseOrderId },
    input.lines.map((l) => ({ ...l, direction: 'ENTRANT' as const })),
    input.attachmentIds,
    actor,
    client,
    { locationId: input.locationId },
  );
}

export async function createExit(input: z.infer<typeof exitSchema>, actor: AuthUser, client: ClientInfo) {
  // Destinataire et rattachement relus en base (jamais repris du client)
  const t = await resolveTarget(input);
  return createMovement(
    'SORTIE',
    {
      budget: input.budget, movementDate: input.movementDate, reason: input.reason, observation: input.observation,
      beneficiaryId: t.beneficiaryId, departmentId: t.departmentId, unitId: t.unitId, serviceId: t.serviceId, location: t.location,
    },
    input.lines.map((l) => ({ articleId: l.articleId, quantity: l.quantity, observation: l.observation, locationId: l.locationId, direction: 'SORTANT' as const })),
    input.attachmentIds,
    actor,
    client,
    // Équipements durables : une affectation nominative par unité sortie
    { after: (tx, created) => createExitAssignments(tx, created, input.lines, t, actor, client, input.responsibleId), locationId: input.locationId },
  );
}

/**
 * Bon d'entrée de retour d'un équipement affecté (sans fournisseur, rattaché à la
 * département qui le rend : déduit du « fait » du plan d'affectation).
 */
export async function createReturnEntry(
  a: { articleId: string; departmentId: string; unitId: string | null; serviceId: string | null },
  at: Date,
  reason: string,
  actor: AuthUser,
  client: ClientInfo,
  after: NonNullable<CreateOptions['after']>,
) {
  return createMovement(
    'ENTREE',
    { movementDate: at, reason: `Restitution d'équipement affecté : ${reason}`, departmentId: a.departmentId, unitId: a.unitId, serviceId: a.serviceId },
    [{ articleId: a.articleId, quantity: 1, direction: 'ENTRANT' }],
    [],
    actor,
    client,
    { after, allowInactiveArticles: true },
  );
}

export async function createAdjustment(input: z.infer<typeof adjustmentSchema>, actor: AuthUser, client: ClientInfo) {
  return createMovement(
    'REGULARISATION',
    { budget: input.budget, movementDate: input.movementDate, reason: input.reason, observation: input.observation },
    input.lines,
    input.attachmentIds,
    actor,
    client,
    { locationId: input.locationId },
  );
}

export async function getMovement(id: string, type?: MovementType) {
  const m = await prisma.stockMovement.findUnique({ where: { id }, include: movementInclude });
  if (!m || (type && m.type !== type)) throw AppError.notFound('Mouvement introuvable');
  // Équipements durables : situation actuelle de chaque unité sortie par ce bon, ou restituée par lui
  const equipment = await prisma.equipmentAssignment.findMany({
    where: { OR: [{ exitMovementId: id, next: { is: null } }, { returnMovementId: id }] },
    orderBy: [{ article: { designation: 'asc' } }, { inventoryNumber: 'asc' }, { serialNumber: 'asc' }],
    select: {
      id: true, status: true, serialNumber: true, inventoryNumber: true, target: true, location: true, assignedAt: true, endedAt: true,
      article: { select: { designation: true } },
      beneficiary: { select: { matricule: true, lastName: true, firstName: true } },
      department: { select: { name: true } },
      service: { select: { name: true } },
    },
  });
  return { ...present(m), equipment };
}

/** Critères de filtrage communs à la liste et aux exports. */
export async function movementWhere(q: Omit<z.infer<typeof listMovementsQuery>, 'page' | 'pageSize' | 'order'>): Promise<Prisma.StockMovementWhereInput> {
  return {
    // Bons du budget, plus les anciens bons mixtes contenant au moins un article du budget
    AND: q.budget ? [{ OR: [{ budget: q.budget }, { budget: null, items: { some: { article: { budget: q.budget } } } }] }] : undefined,
    type: q.type,
    status: q.status,
    movementDate: await localDayRange(q.from, q.to),
    supplierId: q.supplierId,
    beneficiaryId: q.beneficiaryId,
    departmentId: q.departmentId,
    serviceId: q.serviceId,
    createdById: q.createdById,
    items: q.articleId || q.locationId ? { some: { articleId: q.articleId, locationId: q.locationId } } : undefined,
    OR: q.search
      ? [
          { number: { contains: q.search } },
          { invoiceNumber: { contains: q.search } },
          { reason: { contains: q.search } },
          { supplier: { name: { contains: q.search } } },
          { beneficiary: { lastName: { contains: q.search } } },
          { beneficiary: { matricule: { contains: q.search } } },
          { items: { some: { article: { designation: { contains: q.search } } } } },
          ]
      : undefined,
  };
}

export async function listMovements(q: z.infer<typeof listMovementsQuery>) {
  const where = await movementWhere(q);
  const [total, rows] = await prisma.$transaction([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      include: movementInclude,
      orderBy: [{ movementDate: q.order }, { number: q.order }],
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  return { data: rows.map(present), meta: pageMeta(q.page, q.pageSize, total) };
}

/** Annulation tracée : le trigger MariaDB restitue le stock (ou refuse si impossible). */
export async function cancelMovement(id: string, reason: string, actor: AuthUser, client: ClientInfo) {
  const m = await getMovement(id);
  assertBudget(actor, m.budget);
  await assertOpenDate(new Date(m.movementDate), `l'annulation de ${m.number}`);
  if (m.status === 'ANNULE') throw AppError.conflict(`${LABELS[m.type].the.charAt(0).toUpperCase() + LABELS[m.type].the.slice(1)} ${m.number} est déjà annulé(e)`);

  await prisma.$transaction(async (tx) => {
    // Affectations d'équipements du bon : annulées avec lui (ou annulation refusée)
    await onMovementCancel(tx, id, reason, actor);
    await tx.stockMovement.update({
      where: { id },
      data: { status: 'ANNULE', cancelledAt: new Date(), cancelledById: actor.id, cancelReason: reason },
    });
    const items = await tx.stockMovementItem.findMany({ where: { movementId: id }, include: { article: { select: { designation: true } }, location: { select: { name: true } } } });
    const balances = await tx.stockBalance.findMany({ where: { articleId: { in: items.map((i) => i.articleId) } } });
    for (const item of items) {
      const after = balances.find((b) => b.articleId === item.articleId)!.quantity;
      const delta = item.direction === 'ENTRANT' ? -item.quantity : item.quantity;
      await writeAudit({
        actor, client, action: 'ANNULATION', category: 'MOUVEMENT', reason,
        description: `Annulation ${m.number} : ${delta > 0 ? '+' : ''}${delta} - ${item.article.designation}${item.location ? ` (${item.location.name})` : ''}`,
        entityType: 'StockMovement', entityId: id, articleId: item.articleId,
        quantityBefore: after - delta, quantityAfter: after, movementRef: m.number,
      }, tx);
    }
  });
  await afterMovement(m.items.map((i) => i.articleId));
  return getMovement(id);
}

/**
 * Pièces justificatives ajoutées à un bon validé (décharge signée au moment de la remise,
 * facture reçue plus tard…). Le bon lui-même ne change pas ; l'ajout est tracé.
 */
export async function attachToMovement(id: string, attachmentIds: string[], actor: AuthUser, client: ClientInfo) {
  const m = await getMovement(id);
  assertBudget(actor, m.budget);
  if (m.status !== 'VALIDE') throw AppError.conflict(`${m.number} est annulé : on ne lui ajoute plus de pièce`);
  await prisma.$transaction(async (tx) => {
    await linkAttachments(tx, attachmentIds, id, actor.id);
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'MOUVEMENT',
      description: `Ajout de ${attachmentIds.length} pièce(s) justificative(s) au bon ${m.number}`,
      entityType: 'StockMovement', entityId: id, movementRef: m.number,
    }, tx);
  });
  return getMovement(id);
}
