import type { AssignmentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { budgetParam } from '../../utils/budget';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { writeAudit } from '../audit/audit.service';
import { createReturnEntry } from '../movements/movements.service';
import { checkTarget, orgName, resolveTarget, targetFields, TARGETS, type ResolvedTarget } from '../movements/targets';
import { assertBudget } from '../access/access';
import { assertOpenDate } from '../settings/exercise';

/**
 * Suivi nominatif des équipements durables : chaque unité sortie devient une affectation
 * (destinataire, n° de série, n° d'inventaire). Elle se clôt par une restitution (retour en
 * stock par bon d'entrée), une mise au rebut, une réaffectation ou l'annulation du bon.
 */

const STATUSES = ['AFFECTE', 'RESTITUE', 'REBUT', 'REAFFECTE', 'ANNULE'] as const;
const when = z.coerce
  .date({ message: 'Date invalide' })
  .optional()
  .refine((d) => !d || d.getTime() <= Date.now() + 5 * 60_000, 'La date ne peut pas être dans le futur');
const reason = z.string().trim().min(5, 'Le motif doit comporter au moins 5 caractères').max(1000);

export const listEquipmentQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  status: z.enum([...STATUSES, 'TOUS']).default('AFFECTE'),
  target: z.enum(TARGETS).optional(),
  articleId: optionalUuid,
  directionId: optionalUuid,
  serviceId: optionalUuid,
  beneficiaryId: optionalUuid,
  identified: z.enum(['oui', 'non']).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
const ymd = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (AAAA-MM-JJ)'), z.literal(''), z.null()]).optional()
  .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : v === undefined ? undefined : null));
export const identifySchema = z.object({
  serialNumber: optionalText(100, 'Le numéro de série'),
  inventoryNumber: optionalText(50, "Le numéro d'inventaire"),
  /** Fin de garantie de l'unité */
  warrantyUntil: ymd,
  note: optionalText(1000, 'La note'),
});
export const returnSchema = z
  .object({
    outcome: z.enum(['STOCK', 'REBUT'], { message: 'Choisissez : retour en stock ou rebut' }),
    /** État constaté au retour en stock */
    condition: z.enum(['BON', 'USAGE', 'DEFECTUEUX'], { message: "Indiquez l'état de l'équipement rendu" }).optional(),
    reason,
    date: when,
  })
  .refine((d) => d.outcome !== 'STOCK' || !!d.condition, { message: "Indiquez l'état de l'équipement rendu", path: ['condition'] });
export const reassignSchema = z.object({ ...targetFields, reason, date: when }).superRefine(checkTarget);

const userRef = { select: { id: true, firstName: true, lastName: true } } as const;
const include = {
  article: { select: { id: true, code: true, designation: true, budget: true, unitOfMeasure: { select: { abbreviation: true } }, category: { select: { name: true } } } },
  exitMovement: { select: { id: true, number: true, movementDate: true } },
  returnMovement: { select: { id: true, number: true, movementDate: true } },
  beneficiary: { select: { id: true, matricule: true, lastName: true, middleName: true, firstName: true } },
  responsible: { select: { id: true, matricule: true, lastName: true, firstName: true } },
  department: { select: { id: true, name: true } },
  direction: { select: { id: true, name: true } },
  unit: { select: { id: true, name: true } },
  service: { select: { id: true, name: true } },
  assignedBy: userRef,
  endedBy: userRef,
  next: { select: { id: true } },
} satisfies Prisma.EquipmentAssignmentInclude;
type Row = Prisma.EquipmentAssignmentGetPayload<{ include: typeof include }>;

/** Destinataire en clair. */
export function targetLabel(a: Pick<Row, 'target' | 'beneficiary' | 'direction' | 'service' | 'location'>) {
  if (a.target === 'AGENT' && a.beneficiary) return `${[a.beneficiary.lastName, a.beneficiary.middleName, a.beneficiary.firstName].filter(Boolean).join(' ')} (${a.beneficiary.matricule})`;
  if (a.target === 'SERVICE') return orgName('Service', a.service?.name ?? '');
  if (a.target === 'LIEU') return `${a.location} (${a.service ? orgName('Service', a.service.name) : orgName('Direction', a.direction.name)})`;
  return orgName('Direction', a.direction.name);
}
const present = (a: Row) => ({
  ...a, targetLabel: targetLabel(a), nextId: a.next?.id ?? null, next: undefined,
  responsibleLabel: a.responsible ? `${a.responsible.lastName} ${a.responsible.firstName} (${a.responsible.matricule})` : null,
});

/**
 * Agent responsable d'un équipement affecté à une direction, un service ou un lieu :
 * obligatoire, actif et de la même direction. Sans objet pour une affectation à un agent.
 */
async function responsibleFor(db: Prisma.TransactionClient, t: ResolvedTarget, responsibleId?: string | null) {
  if (t.target === 'AGENT') return null;
  if (!responsibleId) throw AppError.badRequest("Désignez l'agent responsable de l'équipement : il en répond pour la direction, le service ou le lieu");
  const b = await db.beneficiary.findUnique({ where: { id: responsibleId } });
  if (!b || b.status !== 'ACTIF') throw AppError.badRequest('Agent responsable introuvable ou désactivé');
  if (b.directionId !== t.directionId) throw AppError.badRequest("L'agent responsable doit appartenir à la direction de l'affectation");
  return b.id;
}
const unitLabel = (a: Pick<Row, 'serialNumber' | 'inventoryNumber' | 'article'>) =>
  `${a.article.code} ${a.article.designation}${a.inventoryNumber ? ` inv. ${a.inventoryNumber}` : ''}${a.serialNumber ? ` S/N ${a.serialNumber}` : ''}`;

/**
 * Un n° de série (par article) ou un n° d'inventaire ne peut être porté que par une
 * seule affectation en cours.
 */
async function assertIdsFree(db: Prisma.TransactionClient, articleId: string, ids: { serialNumber?: string | null; inventoryNumber?: string | null }[], exceptId?: string) {
  const serials = ids.map((i) => i.serialNumber).filter((x): x is string => !!x);
  const inventories = ids.map((i) => i.inventoryNumber).filter((x): x is string => !!x);
  const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  if (dup(serials)) throw AppError.badRequest(`Le numéro de série ${dup(serials)} est saisi deux fois`);
  if (dup(inventories)) throw AppError.badRequest(`Le numéro d'inventaire ${dup(inventories)} est saisi deux fois`);
  if (!serials.length && !inventories.length) return;
  const taken = await db.equipmentAssignment.findFirst({
    where: {
      status: 'AFFECTE',
      id: exceptId ? { not: exceptId } : undefined,
      OR: [
        ...(serials.length ? [{ articleId, serialNumber: { in: serials } }] : []),
        ...(inventories.length ? [{ inventoryNumber: { in: inventories } }] : []),
      ],
    },
    include,
  });
  if (taken) {
    const which = taken.inventoryNumber && inventories.includes(taken.inventoryNumber) ? `Le numéro d'inventaire ${taken.inventoryNumber}` : `Le numéro de série ${taken.serialNumber}`;
    throw AppError.conflict(`${which} est déjà affecté à ${targetLabel(taken)} : restituez ou réaffectez cet équipement`);
  }
}

/** Création des affectations d'un bon de sortie (dans sa transaction) : une ligne par unité durable. */
export async function createExitAssignments(
  tx: Prisma.TransactionClient,
  movement: { id: string; number: string; movementDate: Date; items: { articleId: string; quantity: number }[] },
  lines: { articleId: string; equipment: { serialNumber: string | null; inventoryNumber: string | null }[] }[],
  t: ResolvedTarget,
  actor: AuthUser,
  client: ClientInfo,
  responsibleId?: string | null,
) {
  const durables = new Map(
    (await tx.article.findMany({ where: { id: { in: movement.items.map((i) => i.articleId) }, nature: 'DURABLE' }, select: { id: true, code: true, designation: true } })).map((a) => [a.id, a]),
  );
  for (const line of lines) {
    if (line.equipment.some((e) => e.serialNumber || e.inventoryNumber) && !durables.has(line.articleId)) {
      throw AppError.badRequest("Les numéros de série et d'inventaire ne concernent que les équipements durables");
    }
  }
  // Équipement affecté à une direction, un service ou un lieu : un agent en répond
  const responsible = durables.size ? await responsibleFor(tx, t, responsibleId) : null;
  for (const item of movement.items) {
    const a = durables.get(item.articleId);
    if (!a) continue;
    const ids = lines.find((l) => l.articleId === item.articleId)?.equipment ?? [];
    await assertIdsFree(tx, item.articleId, ids);
    await tx.equipmentAssignment.createMany({
      data: Array.from({ length: item.quantity }, (_, k) => ({
        articleId: item.articleId, exitMovementId: movement.id,
        serialNumber: ids[k]?.serialNumber ?? null, inventoryNumber: ids[k]?.inventoryNumber ?? null,
        target: t.target, beneficiaryId: t.beneficiaryId, departmentId: t.departmentId, directionId: t.directionId,
        unitId: t.unitId, serviceId: t.serviceId, location: t.location, responsibleId: responsible,
        assignedAt: movement.movementDate, assignedById: actor.id,
      })),
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'AFFECTATION',
      description: `Affectation de ${item.quantity} équipement(s) ${a.code} ${a.designation} à ${t.label} (${movement.number})`,
      entityType: 'StockMovement', entityId: movement.id, articleId: item.articleId, movementRef: movement.number,
      newData: { destinataire: t.label, identifiants: ids.filter((i) => i.serialNumber || i.inventoryNumber) },
    }, tx);
  }
}

/**
 * Annulation d'un bon : ses affectations sont annulées avec lui, à condition qu'aucune
 * n'ait déjà été restituée, réaffectée ou mise au rebut. Un bon de retour ne s'annule pas.
 */
export async function onMovementCancel(tx: Prisma.TransactionClient, movementId: string, cancelReason: string, actor: AuthUser) {
  if (await tx.equipmentAssignment.count({ where: { returnMovementId: movementId } })) {
    throw AppError.conflict("Ce bon d'entrée enregistre la restitution d'équipements affectés : il ne peut pas être annulé. Réaffectez l'équipement par une nouvelle sortie");
  }
  // Une unité touchée a sa première affectation close (réaffectée, restituée ou au rebut)
  const closed = await tx.equipmentAssignment.count({ where: { exitMovementId: movementId, previousId: null, status: { not: 'AFFECTE' } } });
  if (closed) {
    throw AppError.conflict(`${closed} équipement(s) de ce bon ont déjà été restitués, réaffectés ou mis au rebut : le bon ne peut plus être annulé`);
  }
  await tx.equipmentAssignment.updateMany({
    where: { exitMovementId: movementId, status: 'AFFECTE' },
    data: { status: 'ANNULE', endedAt: new Date(), endedById: actor.id, endReason: `Bon de sortie annulé : ${cancelReason}` },
  });
}

// ---------------------------------------------------------------------------
// Registre
// ---------------------------------------------------------------------------

export async function listEquipment(q: z.infer<typeof listEquipmentQuery>) {
  const where: Prisma.EquipmentAssignmentWhereInput = {
    status: q.status === 'TOUS' ? undefined : (q.status as AssignmentStatus),
    target: q.target,
    articleId: q.articleId,
    directionId: q.directionId,
    serviceId: q.serviceId,
    beneficiaryId: q.beneficiaryId,
    article: q.budget ? { budget: q.budget } : undefined,
    AND: [
      ...(q.identified === 'oui' ? [{ OR: [{ serialNumber: { not: null } }, { inventoryNumber: { not: null } }] }] : []),
      ...(q.identified === 'non' ? [{ serialNumber: null, inventoryNumber: null }] : []),
      ...(q.search
        ? [{
            OR: [
              { serialNumber: { contains: q.search } }, { inventoryNumber: { contains: q.search } }, { location: { contains: q.search } },
              { article: { code: { contains: q.search } } }, { article: { designation: { contains: q.search } } },
              { beneficiary: { lastName: { contains: q.search } } }, { beneficiary: { firstName: { contains: q.search } } },
              { responsible: { lastName: { contains: q.search } } },
              { beneficiary: { matricule: { contains: q.search } } }, { exitMovement: { number: { contains: q.search } } },
            ],
          }]
        : []),
    ],
  };
  const [total, rows, byStatus] = await Promise.all([
    prisma.equipmentAssignment.count({ where }),
    prisma.equipmentAssignment.findMany({ where, include, orderBy: [{ assignedAt: 'desc' }, { article: { designation: 'asc' } }, { id: 'asc' }], ...paginate(q.page, q.pageSize) }),
    prisma.equipmentAssignment.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: { _all: true } }),
  ]);
  return {
    data: rows.map(present),
    meta: pageMeta(q.page, q.pageSize, total),
    counts: Object.fromEntries(STATUSES.map((s) => [s, byStatus.find((b) => b.status === s)?._count._all ?? 0])),
  };
}

async function getRow(id: string, db: Prisma.TransactionClient = prisma) {
  const a = await db.equipmentAssignment.findUnique({ where: { id }, include });
  if (!a) throw AppError.notFound('Affectation introuvable');
  return a;
}

/** Une affectation avec l'historique complet de l'équipement (affectations précédentes et suivantes). */
export async function getEquipment(id: string) {
  const a = await getRow(id);
  const history: Row[] = [a];
  for (let p = a.previousId; p; ) { const r = await getRow(p); history.unshift(r); p = r.previousId; }
  for (let n = a.next?.id; n; ) { const r = await getRow(n); history.push(r); n = r.next?.id; }
  return { ...present(a), history: history.map(present) };
}

async function lockOpen(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM equipment_assignments WHERE id = ${id} FOR UPDATE`;
  const a = await getRow(id, tx);
  if (a.status !== 'AFFECTE') throw AppError.conflict('Cette affectation est déjà close');
  return a;
}

export async function identifyEquipment(id: string, input: z.infer<typeof identifySchema>, actor: AuthUser, client: ClientInfo) {
  await prisma.$transaction(async (tx) => {
    const a = await lockOpen(tx, id);
    assertBudget(actor, a.article.budget);
    await assertIdsFree(tx, a.articleId, [input], a.id);
    await tx.equipmentAssignment.update({ where: { id }, data: { serialNumber: input.serialNumber, inventoryNumber: input.inventoryNumber, warrantyUntil: input.warrantyUntil, note: input.note } });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'AFFECTATION',
      description: `Identification de l'équipement ${a.article.code} ${a.article.designation} affecté à ${targetLabel(a)}`,
      entityType: 'EquipmentAssignment', entityId: id, articleId: a.articleId, movementRef: a.exitMovement.number,
      oldData: { serialNumber: a.serialNumber, inventoryNumber: a.inventoryNumber, note: a.note },
      newData: { serialNumber: input.serialNumber, inventoryNumber: input.inventoryNumber, note: input.note },
    }, tx);
  });
  return getEquipment(id);
}

/** Restitution : retour en stock (bon d'entrée de retour) ou mise au rebut (aucun mouvement de stock). */
export async function returnEquipment(id: string, input: z.infer<typeof returnSchema>, actor: AuthUser, client: ClientInfo) {
  const a = await getRow(id);
  assertBudget(actor, a.article.budget);
  if (a.status !== 'AFFECTE') throw AppError.conflict('Cette affectation est déjà close');
  const at = input.date ?? new Date();
  if (at < a.assignedAt) throw AppError.badRequest("La date de restitution précède la date d'affectation");
  if (input.outcome === 'REBUT') await assertOpenDate(at, 'une mise au rebut datée de cet exercice');

  if (input.outcome === 'STOCK') {
    // Le bon de retour et la clôture de l'affectation sont créés dans la même transaction
    await createReturnEntry(a, at, input.reason, actor, client, async (tx, movement) => {
      await lockOpen(tx, id);
      await tx.equipmentAssignment.update({
        where: { id }, data: { status: 'RESTITUE', endedAt: at, endedById: actor.id, endReason: input.reason, returnMovementId: movement.id, returnCondition: input.condition },
      });
      await writeAudit({
        actor, client, action: 'MODIFICATION', category: 'AFFECTATION', reason: input.reason,
        description: `Restitution en stock de ${unitLabel(a)} par ${targetLabel(a)} (${movement.number})`,
        entityType: 'EquipmentAssignment', entityId: id, articleId: a.articleId, movementRef: movement.number,
      }, tx);
    });
  } else {
    await prisma.$transaction(async (tx) => {
      await lockOpen(tx, id);
      await tx.equipmentAssignment.update({ where: { id }, data: { status: 'REBUT', endedAt: at, endedById: actor.id, endReason: input.reason } });
      await writeAudit({
        actor, client, action: 'MODIFICATION', category: 'AFFECTATION', reason: input.reason,
        description: `Mise au rebut de ${unitLabel(a)} (affecté à ${targetLabel(a)})`,
        entityType: 'EquipmentAssignment', entityId: id, articleId: a.articleId, movementRef: a.exitMovement.number,
      }, tx);
    });
  }
  return getEquipment(id);
}

/** Réaffectation directe d'un destinataire à un autre, sans repasser par le stock. */
export async function reassignEquipment(id: string, input: z.infer<typeof reassignSchema>, actor: AuthUser, client: ClientInfo) {
  const t = await resolveTarget(input);
  const at = input.date ?? new Date();
  await assertOpenDate(at, 'une réaffectation datée de cet exercice');
  const created = await prisma.$transaction(async (tx) => {
    const a = await lockOpen(tx, id);
    assertBudget(actor, a.article.budget);
    if (at < a.assignedAt) throw AppError.badRequest("La date de réaffectation précède la date d'affectation");
    const same = a.target === t.target && a.beneficiaryId === t.beneficiaryId && a.directionId === t.directionId && a.serviceId === t.serviceId && (a.location ?? null) === t.location;
    if (same) throw AppError.badRequest("L'équipement est déjà affecté à ce destinataire");
    const responsible = await responsibleFor(tx, t, input.responsibleId);
    await tx.equipmentAssignment.update({ where: { id }, data: { status: 'REAFFECTE', endedAt: at, endedById: actor.id, endReason: input.reason } });
    const next = await tx.equipmentAssignment.create({
      data: {
        articleId: a.articleId, exitMovementId: a.exitMovementId, serialNumber: a.serialNumber, inventoryNumber: a.inventoryNumber, note: a.note,
        warrantyUntil: a.warrantyUntil, responsibleId: responsible,
        target: t.target, beneficiaryId: t.beneficiaryId, departmentId: t.departmentId, directionId: t.directionId, unitId: t.unitId, serviceId: t.serviceId,
        location: t.location, assignedAt: at, assignedById: actor.id, previousId: a.id,
      },
    });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'AFFECTATION', reason: input.reason,
      description: `Réaffectation de ${unitLabel(a)} : ${targetLabel(a)} → ${t.label}`,
      entityType: 'EquipmentAssignment', entityId: next.id, articleId: a.articleId, movementRef: a.exitMovement.number,
      oldData: { destinataire: targetLabel(a) }, newData: { destinataire: t.label },
    }, tx);
    return next;
  });
  return getEquipment(created.id);
}
