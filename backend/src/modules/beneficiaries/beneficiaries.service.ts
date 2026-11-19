import type { Prisma, RecordStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { writeAudit } from '../audit/audit.service';
import type { createBeneficiarySchema, listBeneficiariesQuery, updateBeneficiarySchema } from './beneficiaries.schemas';

const orgRef = { select: { id: true, code: true, name: true } } as const;

const beneficiaryInclude = {
  department: orgRef,
  direction: orgRef,
  unit: orgRef,
  service: orgRef,
  _count: { select: { movements: true } },
} satisfies Prisma.BeneficiaryInclude;

type BeneficiaryFull = Prisma.BeneficiaryGetPayload<{ include: typeof beneficiaryInclude }>;

const snapshot = (b: BeneficiaryFull) => ({
  matricule: b.matricule, lastName: b.lastName, middleName: b.middleName, firstName: b.firstName,
  jobTitle: b.jobTitle, email: b.email, phone: b.phone, status: b.status,
  department: b.department.name, direction: b.direction.name, unit: b.unit.name, service: b.service.name,
});

const fullName = (b: { lastName: string; middleName: string | null; firstName: string }) =>
  [b.lastName, b.middleName, b.firstName].filter(Boolean).join(' ');

/**
 * Vérifie la chaîne Département > Direction > Unité > Service AVANT écriture,
 * pour renvoyer un message précis (la base le garantit aussi par trigger).
 */
async function assertHierarchy(ids: { departmentId: string; directionId: string; unitId: string; serviceId: string }) {
  const service = await prisma.service.findUnique({
    where: { id: ids.serviceId },
    include: { unit: { include: { direction: { include: { department: true } } } } },
  });
  if (!service) throw AppError.badRequest('Service introuvable');
  const unit = service.unit;
  const direction = unit.direction;
  const department = direction.department;

  if (unit.id !== ids.unitId) throw AppError.badRequest("Le service choisi n'appartient pas à l'unité choisie");
  if (direction.id !== ids.directionId) throw AppError.badRequest("L'unité choisie n'appartient pas à la direction choisie");
  if (department.id !== ids.departmentId) throw AppError.badRequest("La direction choisie n'appartient pas au département choisi");

  const inactive = [
    [department, 'le département'], [direction, 'la direction'], [unit, "l'unité"], [service, 'le service'],
  ].find(([e]) => (e as { status: RecordStatus }).status !== 'ACTIF');
  if (inactive) {
    const [e, label] = inactive as [{ name: string }, string];
    throw AppError.badRequest(`Rattachement impossible : ${label} « ${e.name} » est désactivé`);
  }
}

async function assertMatriculeFree(matricule: string, excludeId?: string) {
  const existing = await prisma.beneficiary.findUnique({ where: { matricule } });
  if (existing && existing.id !== excludeId) {
    throw AppError.conflict(`Le matricule « ${matricule} » est déjà attribué à ${fullName(existing)}`);
  }
}

async function getFull(id: string) {
  const b = await prisma.beneficiary.findUnique({ where: { id }, include: beneficiaryInclude });
  if (!b) throw AppError.notFound('Bénéficiaire introuvable');
  return b;
}

// ---------------------------------------------------------------------------

export async function list(q: z.infer<typeof listBeneficiariesQuery>) {
  const terms = q.search?.split(/\s+/).filter(Boolean) ?? [];
  const where: Prisma.BeneficiaryWhereInput = {
    status: q.status,
    departmentId: q.departmentId,
    directionId: q.directionId,
    unitId: q.unitId,
    serviceId: q.serviceId,
    // Chaque mot doit apparaître dans au moins un champ (« mbuyi patrick » fonctionne)
    AND: terms.map((t) => ({
      OR: [
        { matricule: { contains: t, mode: 'insensitive' } },
        { lastName: { contains: t, mode: 'insensitive' } },
        { middleName: { contains: t, mode: 'insensitive' } },
        { firstName: { contains: t, mode: 'insensitive' } },
        { email: { contains: t, mode: 'insensitive' } },
        { jobTitle: { contains: t, mode: 'insensitive' } },
      ],
    })),
  };
  const orderBy: Prisma.BeneficiaryOrderByWithRelationInput[] =
    q.sort === 'lastName' ? [{ lastName: q.order }, { firstName: q.order }] : [{ [q.sort]: q.order }];

  const [total, data] = await prisma.$transaction([
    prisma.beneficiary.count({ where }),
    prisma.beneficiary.findMany({ where, include: beneficiaryInclude, orderBy, ...paginate(q.page, q.pageSize) }),
  ]);
  return { data, meta: pageMeta(q.page, q.pageSize, total) };
}

export const get = getFull;

/** Recherche rapide de bénéficiaires actifs, avec leur rattachement (formulaire de sortie). */
export async function lookup(q: string, limit: number) {
  const terms = q.split(/\s+/).filter(Boolean);
  return prisma.beneficiary.findMany({
    where: {
      status: 'ACTIF',
      AND: terms.map((t) => ({
        OR: [
          { matricule: { contains: t, mode: 'insensitive' } },
          { lastName: { contains: t, mode: 'insensitive' } },
          { middleName: { contains: t, mode: 'insensitive' } },
          { firstName: { contains: t, mode: 'insensitive' } },
        ],
      })),
    },
    include: { department: orgRef, direction: orgRef, unit: orgRef, service: orgRef },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    take: limit,
  });
}

export async function create(input: z.infer<typeof createBeneficiarySchema>, actor: AuthUser, client: ClientInfo) {
  await assertMatriculeFree(input.matricule);
  await assertHierarchy(input);

  return prisma.$transaction(async (tx) => {
    const b = await tx.beneficiary.create({ data: input, include: beneficiaryInclude });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'ORGANISATION',
      description: `Création du bénéficiaire ${b.matricule} - ${fullName(b)}`,
      entityType: 'Beneficiary', entityId: b.id, newData: snapshot(b),
    }, tx);
    return b;
  });
}

export async function update(id: string, input: z.infer<typeof updateBeneficiarySchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getFull(id);
  if (input.matricule && input.matricule !== before.matricule) await assertMatriculeFree(input.matricule, id);

  const orgChanged = ['departmentId', 'directionId', 'unitId', 'serviceId'].some((k) => k in input);
  if (orgChanged) {
    await assertHierarchy({
      departmentId: input.departmentId ?? before.departmentId,
      directionId: input.directionId ?? before.directionId,
      unitId: input.unitId ?? before.unitId,
      serviceId: input.serviceId ?? before.serviceId,
    });
  }

  return prisma.$transaction(async (tx) => {
    const after = await tx.beneficiary.update({ where: { id }, data: input, include: beneficiaryInclude });
    const movedService = before.serviceId !== after.serviceId;
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'ORGANISATION',
      description: movedService
        ? `Mutation du bénéficiaire ${after.matricule} : ${before.service.name} → ${after.service.name}`
        : `Modification du bénéficiaire ${after.matricule} - ${fullName(after)}`,
      entityType: 'Beneficiary', entityId: id, oldData: snapshot(before), newData: snapshot(after),
    }, tx);
    return after;
  });
}

export async function setStatus(id: string, status: RecordStatus, reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const before = await getFull(id);
  if (before.status === status) return before;
  if (status === 'ACTIF') await assertHierarchy(before); // rattachement encore actif ?

  return prisma.$transaction(async (tx) => {
    const after = await tx.beneficiary.update({ where: { id }, data: { status }, include: beneficiaryInclude });
    await writeAudit({
      actor, client, reason, category: 'ORGANISATION',
      action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION',
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} du bénéficiaire ${after.matricule} - ${fullName(after)}`,
      entityType: 'Beneficiary', entityId: id, oldData: { status: before.status }, newData: { status },
    }, tx);
    return after;
  });
}

/** Suppression d'un bénéficiaire sans aucune sortie (sinon : désactivation). */
export async function remove(id: string, actor: AuthUser, client: ClientInfo) {
  const b = await getFull(id);
  if (b._count.movements > 0) {
    throw AppError.conflict(
      `Impossible de supprimer ${fullName(b)} : ${b._count.movements} sortie(s) lui sont attribuées. Désactivez ce bénéficiaire plutôt.`,
    );
  }
  await prisma.$transaction(async (tx) => {
    await tx.beneficiary.delete({ where: { id } });
    await writeAudit({
      actor, client, action: 'SUPPRESSION', category: 'ORGANISATION',
      description: `Suppression du bénéficiaire ${b.matricule} - ${fullName(b)}`,
      entityType: 'Beneficiary', entityId: id, oldData: snapshot(b),
    }, tx);
  });
}
