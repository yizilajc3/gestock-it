import { Prisma, type RecordStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { budgetEnum, budgetParam } from '../../utils/budget';
import { decryptSecret, encryptSecret } from '../../utils/crypto';
import { pageMeta, paginate, paginationSchema, searchParam } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { afterLicenseChange } from '../alerts/alerts.service';
import { localDate } from '../analytics/period';
import { writeAudit } from '../audit/audit.service';
import { getSetting } from '../settings/settings.service';
import { assertBudget } from '../access/access';

/**
 * Registre des licences d'applications et de leurs attributions.
 *  - la clé est chiffrée (AES-256-GCM) et jamais renvoyée dans les listes ou fiches :
 *    sa consultation passe par revealKey(), tracée dans l'audit ;
 *  - une attribution occupe des places ; la somme des places attribuées ne dépasse
 *    jamais le nombre de postes de la licence (contrôle sous verrou de ligne) ;
 *  - une attribution n'est jamais supprimée : elle est libérée (historique conservé).
 */

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (AAAA-MM-JJ)');
const optionalDate = z.union([ymd, z.literal(''), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null));
const seats = (label: string) =>
  z.coerce.number({ message: `${label} invalide` }).int(`${label} : nombre entier attendu`).min(1, `${label} : au moins 1`).max(100_000, `${label} trop élevé`);

const licenseFields = {
  software: z.string().trim().min(1, 'Le nom du logiciel est requis').max(150),
  publisher: optionalText(150, "L'éditeur"),
  version: optionalText(50, 'La version'),
  type: z.enum(['PERPETUELLE', 'ABONNEMENT'], { message: 'Type de licence invalide' }),
  seats: seats('Le nombre de postes'),
  budget: budgetEnum,
  purchaseDate: optionalDate,
  startDate: optionalDate,
  expiryDate: optionalDate,
  // null et '' d'abord : z.coerce.number() transformerait null en 0
  cost: z.union([z.null(), z.literal(''), z.coerce.number({ message: 'Coût invalide' }).min(0, 'Le coût ne peut pas être négatif').max(1_000_000_000).multipleOf(0.01, 'Deux décimales maximum')])
    .optional().transform((v) => (v === undefined ? undefined : v === '' ? null : v)),
  supplierId: z.union([z.uuid('Fournisseur invalide'), z.literal(''), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null)),
  contractRef: optionalText(100, 'La référence du contrat'),
  /** Clé : absente = inchangée, vide = effacée, texte = remplacée (chiffrée) */
  licenseKey: z.union([z.string().trim().max(2000, 'Clé trop longue'), z.null()]).optional(),
  notes: optionalText(2000, 'Les notes'),
};
const datesCoherent = (d: { type?: string; expiryDate?: string | null; startDate?: string | null }) =>
  !(d.startDate && d.expiryDate && d.expiryDate < d.startDate);

export const createLicenseSchema = z
  .object(licenseFields)
  .refine((d) => d.type !== 'ABONNEMENT' || !!d.expiryDate, { message: "La date d'expiration est obligatoire pour un abonnement", path: ['expiryDate'] })
  .refine(datesCoherent, { message: "La date d'expiration doit suivre la date de début", path: ['expiryDate'] });
export const updateLicenseSchema = z.object(licenseFields).partial().refine(datesCoherent, { message: "La date d'expiration doit suivre la date de début", path: ['expiryDate'] });

export const listLicensesQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  type: z.enum(['PERPETUELLE', 'ABONNEMENT']).optional(),
  status: z.enum(['ACTIF', 'INACTIF', 'TOUS']).default('ACTIF'),
  /** proche : expire dans la fenêtre d'alerte ; expiree : échéance dépassée */
  echeance: z.enum(['proche', 'expiree']).optional(),
  supplierId: optionalUuid,
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

export const assignSchema = z
  .object({
    target: z.enum(['AGENT', 'DEPARTEMENT', 'SERVICE', 'POSTE'], { message: "Type d'attribution invalide" }),
    beneficiaryId: optionalUuid,
    departmentId: optionalUuid,
    serviceId: optionalUuid,
    device: optionalText(100, 'Le poste'),
    /** Poste choisi dans le registre des équipements affectés */
    equipmentId: optionalUuid,
    seats: seats('Le nombre de places').default(1),
    note: optionalText(500, 'La note'),
  })
  .refine((d) => (d.target === 'AGENT' ? !!d.beneficiaryId : d.target === 'DEPARTEMENT' ? !!d.departmentId : d.target === 'SERVICE' ? !!d.serviceId : !!(d.device || d.equipmentId)), {
    message: 'Choisissez le bénéficiaire de l’attribution', path: ['target'],
  });
export const releaseSchema = z.object({ reason: z.string().trim().min(3, 'Indiquez le motif de la libération').max(500) });

// ---------------------------------------------------------------------------

const userRef = { select: { id: true, firstName: true, lastName: true } } as const;
const licenseInclude = {
  supplier: { select: { id: true, code: true, name: true } },
  assignments: { where: { releasedAt: null }, select: { seats: true } },
  createdBy: userRef,
  updatedBy: userRef,
} satisfies Prisma.SoftwareLicenseInclude;
type LicenseRow = Prisma.SoftwareLicenseGetPayload<{ include: typeof licenseInclude }>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s: string | null | undefined) => (s === undefined ? undefined : s ? new Date(`${s}T00:00:00Z`) : null);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Fenêtre d'alerte (jours avant l'échéance) et date du jour locale. */
async function expiryContext() {
  const rule = await prisma.alertRule.findUnique({ where: { type: 'LICENCE_EXPIRATION' } });
  const daysBefore = Number((rule?.parameters as { daysBefore?: number } | null)?.daysBefore ?? 90);
  return { daysBefore, today: localDate(String(await getSetting('app.timezone')), new Date()) };
}

type ExpiryState = 'PERPETUELLE' | 'EN_COURS' | 'PROCHE' | 'EXPIREE';
function present(l: LicenseRow, ctx: { daysBefore: number; today: string }) {
  const { keyEncrypted, assignments, ...rest } = l;
  const used = assignments.reduce((n, a) => n + a.seats, 0);
  const expiry = day(l.expiryDate);
  const daysLeft = expiry ? daysBetween(ctx.today, expiry) : null;
  const expiryState: ExpiryState = !expiry ? 'PERPETUELLE' : daysLeft! < 0 ? 'EXPIREE' : daysLeft! <= ctx.daysBefore ? 'PROCHE' : 'EN_COURS';
  return {
    ...rest,
    purchaseDate: day(l.purchaseDate), startDate: day(l.startDate), expiryDate: expiry,
    cost: l.cost === null ? null : Number(l.cost),
    hasKey: !!keyEncrypted, usedSeats: used, freeSeats: Math.max(0, l.seats - used), daysLeft, expiryState,
  };
}

const snapshot = (l: LicenseRow) => ({
  code: l.code, software: l.software, publisher: l.publisher, version: l.version, type: l.type, seats: l.seats, budget: l.budget,
  purchaseDate: day(l.purchaseDate), startDate: day(l.startDate), expiryDate: day(l.expiryDate),
  cost: l.cost === null ? null : Number(l.cost), supplier: l.supplier?.name ?? null, contractRef: l.contractRef,
  key: l.keyEncrypted ? '(clé enregistrée)' : null, notes: l.notes, status: l.status,
});

async function getRow(id: string) {
  const l = await prisma.softwareLicense.findUnique({ where: { id }, include: licenseInclude });
  if (!l) throw AppError.notFound('Licence introuvable');
  return l;
}

async function assertSupplier(id: string | null | undefined) {
  if (!id) return;
  const s = await prisma.supplier.findUnique({ where: { id } });
  if (!s) throw AppError.badRequest('Fournisseur introuvable');
  if (s.status !== 'ACTIF') throw AppError.badRequest(`Le fournisseur « ${s.name} » est désactivé`);
}

/** Code suivant LIC-0001 (compteur verrouillé, comme les codes articles). */
async function nextCode(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`
    INSERT INTO document_sequences (\`key\`, last_value, updated_at) VALUES ('LIC', 0, UTC_TIMESTAMP(3))
    ON DUPLICATE KEY UPDATE updated_at = UTC_TIMESTAMP(3)`;
  const [{ max }] = await tx.$queryRaw<{ max: unknown }[]>`
    SELECT MAX(CAST(SUBSTRING(code, 5) AS UNSIGNED)) AS max FROM software_licenses WHERE code REGEXP '^LIC-[0-9]+$' LOCK IN SHARE MODE`;
  return `LIC-${String(Number(max ?? 0) + 1).padStart(4, '0')}`;
}

// ---------------------------------------------------------------------------
// Registre
// ---------------------------------------------------------------------------

export async function listLicenses(q: z.infer<typeof listLicensesQuery>) {
  const ctx = await expiryContext();
  const today = new Date(`${ctx.today}T00:00:00Z`);
  const limit = new Date(today.getTime() + ctx.daysBefore * 86_400_000);
  const where: Prisma.SoftwareLicenseWhereInput = {
    budget: q.budget,
    type: q.echeance ? 'ABONNEMENT' : q.type,
    status: q.status === 'TOUS' ? undefined : q.status,
    supplierId: q.supplierId,
    expiryDate: q.echeance === 'expiree' ? { lt: today } : q.echeance === 'proche' ? { gte: today, lte: limit } : undefined,
    OR: q.search
      ? [{ code: { contains: q.search } }, { software: { contains: q.search } }, { publisher: { contains: q.search } }, { contractRef: { contains: q.search } }]
      : undefined,
  };
  const [total, rows, counts] = await prisma.$transaction([
    prisma.softwareLicense.count({ where }),
    prisma.softwareLicense.findMany({ where, include: licenseInclude, orderBy: [{ software: 'asc' }, { code: 'asc' }], ...paginate(q.page, q.pageSize) }),
    // Compteurs des onglets d'échéance (licences actives de l'espace)
    prisma.softwareLicense.findMany({ where: { budget: q.budget, status: 'ACTIF' }, select: { expiryDate: true, seats: true } }),
  ]);
  const summary = { total: counts.length, proche: 0, expiree: 0, seats: 0 };
  for (const c of counts) {
    summary.seats += c.seats;
    if (!c.expiryDate) continue;
    if (c.expiryDate < today) summary.expiree++;
    else if (c.expiryDate <= limit) summary.proche++;
  }
  return { data: rows.map((r) => present(r, ctx)), meta: pageMeta(q.page, q.pageSize, total), summary: { ...summary, daysBefore: ctx.daysBefore } };
}

export async function getLicense(id: string) {
  const [l, ctx, assignments] = await Promise.all([
    getRow(id),
    expiryContext(),
    prisma.licenseAssignment.findMany({
      where: { licenseId: id },
      include: {
        beneficiary: { select: { id: true, matricule: true, lastName: true, middleName: true, firstName: true, service: { select: { name: true } } } },
        department: { select: { id: true, name: true } },
        service: { select: { id: true, name: true } },
        equipment: { select: { id: true, inventoryNumber: true, serialNumber: true, status: true, article: { select: { code: true, designation: true } } } },
        assignedBy: userRef,
        releasedBy: userRef,
      },
      orderBy: [{ releasedAt: { sort: 'asc', nulls: 'first' } }, { assignedAt: 'desc' }],
    }),
  ]);
  const renewals = await prisma.licenseRenewal.findMany({ where: { licenseId: id }, orderBy: { renewedAt: 'desc' }, include: { renewedBy: userRef } });
  return {
    ...present(l, ctx), assignments,
    renewals: renewals.map((r) => ({ ...r, previousExpiry: day(r.previousExpiry), newExpiry: day(r.newExpiry), cost: r.cost === null ? null : Number(r.cost) })),
  };
}

export async function createLicense(input: z.infer<typeof createLicenseSchema>, actor: AuthUser, client: ClientInfo) {
  assertBudget(actor, input.budget);
  await assertSupplier(input.supplierId);
  const { licenseKey, purchaseDate, startDate, expiryDate, ...data } = input;
  const created = await prisma.$transaction(async (tx) => {
    const l = await tx.softwareLicense.create({
      data: {
        ...data,
        code: await nextCode(tx),
        purchaseDate: toDate(purchaseDate), startDate: toDate(startDate), expiryDate: data.type === 'PERPETUELLE' ? null : toDate(expiryDate),
        keyEncrypted: licenseKey ? encryptSecret(licenseKey) : null,
        createdById: actor.id, updatedById: actor.id,
      },
      include: licenseInclude,
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'LICENCE',
      description: `Création de la licence ${l.code} - ${l.software} (${l.seats} poste(s))`,
      entityType: 'SoftwareLicense', entityId: l.id, newData: snapshot(l),
    }, tx);
    return l;
  });
  await afterLicenseChange();
  return present(created, await expiryContext());
}

export async function updateLicense(id: string, input: z.infer<typeof updateLicenseSchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getRow(id);
  assertBudget(actor, before.budget);
  if (input.budget) assertBudget(actor, input.budget);
  const used = before.assignments.reduce((n, a) => n + a.seats, 0);
  if (input.seats !== undefined && input.seats < used) {
    throw AppError.conflict(`${used} poste(s) sont attribués : libérez des attributions avant de réduire la licence à ${input.seats} poste(s)`);
  }
  const type = input.type ?? before.type;
  const expiry = input.expiryDate !== undefined ? input.expiryDate : day(before.expiryDate);
  if (type === 'ABONNEMENT' && !expiry) throw AppError.badRequest("La date d'expiration est obligatoire pour un abonnement");
  if (input.supplierId && input.supplierId !== before.supplierId) await assertSupplier(input.supplierId);

  const { licenseKey, purchaseDate, startDate, expiryDate, ...data } = input;
  const after = await prisma.$transaction(async (tx) => {
    const l = await tx.softwareLicense.update({
      where: { id },
      data: {
        ...data,
        purchaseDate: toDate(purchaseDate), startDate: toDate(startDate),
        expiryDate: type === 'PERPETUELLE' ? null : toDate(expiryDate),
        keyEncrypted: licenseKey === undefined ? undefined : licenseKey ? encryptSecret(licenseKey) : null,
        updatedById: actor.id,
      },
      include: licenseInclude,
    });
    // Échéance repoussée : renouvellement historisé (ancienne et nouvelle échéance, coût)
    if (l.expiryDate && (!before.expiryDate || l.expiryDate > before.expiryDate) && l.type === 'ABONNEMENT' && before.type === 'ABONNEMENT') {
      await tx.licenseRenewal.create({
        data: { licenseId: id, previousExpiry: before.expiryDate, newExpiry: l.expiryDate, cost: l.cost, contractRef: l.contractRef, renewedById: actor.id },
      });
    }
    const keyChange = licenseKey === undefined ? '' : licenseKey ? ', clé remplacée' : ', clé effacée';
    const renewed = before.expiryDate && l.expiryDate && l.expiryDate > before.expiryDate ? `, renouvelée jusqu'au ${day(l.expiryDate)!.split('-').reverse().join('/')}` : '';
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'LICENCE',
      description: `Modification de la licence ${l.code} - ${l.software}${renewed}${keyChange}`,
      entityType: 'SoftwareLicense', entityId: id, oldData: snapshot(before), newData: snapshot(l),
    }, tx);
    return l;
  });
  await afterLicenseChange();
  return present(after, await expiryContext());
}

export async function setLicenseStatus(id: string, status: RecordStatus, reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const before = await getRow(id);
  assertBudget(actor, before.budget);
  if (before.status === status) return present(before, await expiryContext());
  const after = await prisma.$transaction(async (tx) => {
    const l = await tx.softwareLicense.update({ where: { id }, data: { status, updatedById: actor.id }, include: licenseInclude });
    await writeAudit({
      actor, client, reason, category: 'LICENCE', action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION',
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} de la licence ${l.code} - ${l.software}`,
      entityType: 'SoftwareLicense', entityId: id, oldData: { status: before.status }, newData: { status },
    }, tx);
    return l;
  });
  await afterLicenseChange();
  return present(after, await expiryContext());
}

/** Clé en clair : réservée à licenses.keys, chaque consultation est tracée. */
export async function revealKey(id: string, actor: AuthUser, client: ClientInfo) {
  const l = await prisma.softwareLicense.findUnique({ where: { id }, select: { id: true, code: true, software: true, keyEncrypted: true, budget: true } });
  if (!l) throw AppError.notFound('Licence introuvable');
  assertBudget(actor, l.budget);
  if (!l.keyEncrypted) throw AppError.notFound("Aucune clé n'est enregistrée pour cette licence");
  const key = decryptSecret(l.keyEncrypted);
  if (key === null) throw new AppError(500, 'La clé ne peut pas être déchiffrée (clé de chiffrement du serveur modifiée ?)', 'CLE_ILLISIBLE');
  await writeAudit({
    actor, client, action: 'CONSULTATION', category: 'LICENCE',
    description: `Consultation de la clé de la licence ${l.code} - ${l.software}`, entityType: 'SoftwareLicense', entityId: l.id,
  });
  return { key };
}

// ---------------------------------------------------------------------------
// Attributions
// ---------------------------------------------------------------------------

export async function assignLicense(id: string, input: z.infer<typeof assignSchema>, actor: AuthUser, client: ClientInfo) {
  const lic = await getRow(id);
  assertBudget(actor, lic.budget);
  if (lic.status !== 'ACTIF') throw AppError.badRequest(`La licence ${lic.code} est désactivée`);
  const ctx = await expiryContext();
  if (lic.expiryDate && day(lic.expiryDate)! < ctx.today) throw AppError.badRequest(`La licence ${lic.code} est expirée : renouvelez-la avant de l'attribuer`);

  // Cible : contrôlée et décrite (jamais reprise du client sans vérification)
  const target = { beneficiaryId: null as string | null, departmentId: null as string | null, serviceId: null as string | null, device: null as string | null, equipmentId: null as string | null };
  let label: string;
  if (input.target === 'AGENT') {
    const b = await prisma.beneficiary.findUnique({ where: { id: input.beneficiaryId! } });
    if (!b) throw AppError.badRequest('Bénéficiaire introuvable');
    if (b.status !== 'ACTIF') throw AppError.badRequest(`Le bénéficiaire ${b.lastName} ${b.firstName} est désactivé`);
    target.beneficiaryId = b.id;
    label = `${b.lastName} ${b.firstName} (${b.matricule})`;
  } else if (input.target === 'DEPARTEMENT') {
    const d = await prisma.department.findUnique({ where: { id: input.departmentId! } });
    if (!d) throw AppError.badRequest('Département introuvable');
    if (d.status !== 'ACTIF') throw AppError.badRequest(`Le département « ${d.name} » est désactivé`);
    target.departmentId = d.id;
    label = d.name;
  } else if (input.target === 'SERVICE') {
    const s = await prisma.service.findUnique({ where: { id: input.serviceId! } });
    if (!s) throw AppError.badRequest('Service introuvable');
    if (s.status !== 'ACTIF') throw AppError.badRequest(`Le service « ${s.name} » est désactivé`);
    target.serviceId = s.id;
    label = s.name;
  } else if (input.equipmentId) {
    // Poste du registre : équipement en service, désigné par son inventaire ou son numéro de série
    const e = await prisma.equipmentAssignment.findUnique({ where: { id: input.equipmentId }, include: { article: { select: { designation: true } } } });
    if (!e || e.status !== 'AFFECTE') throw AppError.badRequest("Ce poste n'est plus en service dans le registre des équipements");
    target.equipmentId = e.id;
    target.device = input.device || e.inventoryNumber || e.serialNumber || e.article.designation;
    label = `poste ${target.device}`;
  } else {
    target.device = input.device!;
    label = `poste ${input.device}`;
  }

  const created = await prisma.$transaction(async (tx) => {
    // Verrou de la licence : deux attributions simultanées ne dépassent pas le nombre de postes
    const [locked] = await tx.$queryRaw<{ seats: number }[]>`SELECT seats FROM software_licenses WHERE id = ${id} FOR UPDATE`;
    const active = await tx.licenseAssignment.findMany({ where: { licenseId: id, releasedAt: null } });
    const used = active.reduce((n, a) => n + a.seats, 0);
    if (used + input.seats > locked.seats) {
      throw new AppError(409, `Plus assez de postes : ${locked.seats - used} disponible(s) sur ${locked.seats}, ${input.seats} demandé(s)`, 'LICENCE_COMPLETE');
    }
    const same = active.find((a) => a.target === input.target && a.beneficiaryId === target.beneficiaryId && a.departmentId === target.departmentId
      && a.serviceId === target.serviceId && (a.device ?? '').toLowerCase() === (target.device ?? '').toLowerCase());
    if (same) throw AppError.conflict(`La licence est déjà attribuée à ${label} : modifiez ou libérez cette attribution`);

    const a = await tx.licenseAssignment.create({
      data: { licenseId: id, target: input.target, ...target, seats: input.seats, note: input.note ?? null, assignedById: actor.id },
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'LICENCE',
      description: `Attribution de la licence ${lic.code} - ${lic.software} à ${label} (${input.seats} poste(s))`,
      entityType: 'LicenseAssignment', entityId: a.id, newData: { license: lic.code, target: input.target, to: label, seats: input.seats },
    }, tx);
    return a;
  });
  return created;
}

export async function releaseAssignment(assignmentId: string, reason: string, actor: AuthUser, client: ClientInfo) {
  const a = await prisma.licenseAssignment.findUnique({
    where: { id: assignmentId },
    include: { license: { select: { code: true, software: true, budget: true } }, beneficiary: true, department: true, service: true },
  });
  if (!a) throw AppError.notFound('Attribution introuvable');
  assertBudget(actor, a.license.budget);
  if (a.releasedAt) throw AppError.conflict('Cette attribution est déjà libérée');
  const label = a.beneficiary ? `${a.beneficiary.lastName} ${a.beneficiary.firstName} (${a.beneficiary.matricule})`
    : a.department?.name ?? a.service?.name ?? `poste ${a.device}`;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.licenseAssignment.update({ where: { id: assignmentId }, data: { releasedAt: new Date(), releasedById: actor.id, releaseReason: reason } });
    await writeAudit({
      actor, client, reason, action: 'MODIFICATION', category: 'LICENCE',
      description: `Libération de la licence ${a.license.code} - ${a.license.software} attribuée à ${label} (${a.seats} poste(s))`,
      entityType: 'LicenseAssignment', entityId: a.id, oldData: { released: false }, newData: { released: true },
    }, tx);
    return updated;
  });
}
