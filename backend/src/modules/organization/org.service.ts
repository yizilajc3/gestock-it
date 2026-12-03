import type { Prisma, RecordStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { writeAudit } from '../audit/audit.service';
import { ORG_LEVELS, type OrgLevel, type OrgLevelKey } from './org.levels';
import type { createOrgSchema, listOrgQuery, updateOrgSchema } from './org.schemas';
import { assertNothingHeld } from '../equipment/holdings';

/** Ligne commune aux 4 tables de la hiérarchie. */
interface OrgRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: RecordStatus;
  departmentId?: string;
  directionId?: string;
  unitId?: string;
  _count?: Record<string, number>;
}

/**
 * Accès générique aux délégués Prisma department / direction / unit / service.
 * Les 4 tables partagent les mêmes colonnes (code, name, description, status) :
 * le typage est volontairement relâché ici et uniquement ici.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
interface Delegate {
  findMany(args: any): Promise<OrgRow[]>;
  findUnique(args: any): Promise<OrgRow | null>;
  findFirst(args: any): Promise<OrgRow | null>;
  count(args: any): Promise<number>;
  create(args: any): Promise<OrgRow>;
  update(args: any): Promise<OrgRow>;
  delete(args: any): Promise<OrgRow>;
}
const delegate = (key: OrgLevelKey, db: Prisma.TransactionClient = prisma) => (db as any)[key] as Delegate;
/* eslint-enable @typescript-eslint/no-explicit-any */

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function countSelect(level: OrgLevel) {
  return { select: Object.fromEntries(Object.keys(level.counts).map((k) => [k, true])) };
}

const snapshot = (row: OrgRow, level: OrgLevel) => ({
  code: row.code,
  name: row.name,
  description: row.description,
  status: row.status,
  ...(level.parent ? { [level.parent.field]: row[level.parent.field] } : {}),
});

async function getRow(level: OrgLevel, id: string) {
  const row = await delegate(level.key).findUnique({ where: { id }, include: { ...level.include, _count: countSelect(level) } });
  if (!row) throw AppError.notFound(`${capitalize(level.singular)} introuvable`);
  return row;
}

async function assertParent(level: OrgLevel, parentId: string | undefined) {
  if (!level.parent) return;
  const parentLevel = ORG_LEVELS[level.parent.level];
  if (!parentId) throw AppError.badRequest(`${capitalize(parentLevel.the)} de rattachement est obligatoire`);
  const parent = await delegate(parentLevel.key).findUnique({ where: { id: parentId } });
  if (!parent) throw AppError.badRequest(`${capitalize(parentLevel.singular)} de rattachement introuvable`);
  if (parent.status !== 'ACTIF') {
    throw AppError.badRequest(`Rattachement impossible : ${parentLevel.the} « ${parent.name} » est désactivé${parentLevel.feminine ? 'e' : ''}`);
  }
}

async function assertUnique(level: OrgLevel, data: { code?: string; name?: string; parentId?: string }, excludeId?: string) {
  const d = delegate(level.key);
  const notSelf = excludeId ? { id: { not: excludeId } } : {};
  if (data.code && (await d.findFirst({ where: { code: data.code, ...notSelf } }))) {
    throw AppError.conflict(`Le code « ${data.code} » est déjà utilisé par un${level.feminine ? 'e' : ''} autre ${level.singular}`);
  }
  if (data.name) {
    const scope = level.parent ? { [level.parent.field]: data.parentId } : {};
    if (await d.findFirst({ where: { name: { equals: data.name }, ...scope, ...notSelf } })) {
      throw AppError.conflict(
        level.parent
          ? `Un${level.feminine ? 'e' : ''} ${level.singular} porte déjà ce nom dans ${ORG_LEVELS[level.parent.level].the} choisi${ORG_LEVELS[level.parent.level].feminine ? 'e' : ''}`
          : `Un ${level.singular} porte déjà ce nom`,
      );
    }
  }
}

// ---------------------------------------------------------------------------

export async function list(key: OrgLevelKey, q: z.infer<typeof listOrgQuery>) {
  const level = ORG_LEVELS[key];
  const where = {
    status: q.status,
    ...level.ancestorWhere(q),
    OR: q.search
      ? [{ code: { contains: q.search } }, { name: { contains: q.search } }]
      : undefined,
  };
  const d = delegate(key);
  const [total, data] = await Promise.all([
    d.count({ where }),
    d.findMany({
      where,
      include: { ...level.include, _count: countSelect(level) },
      orderBy: [{ [q.sort]: q.order }, { id: 'asc' }],
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  return { data, meta: pageMeta(q.page, q.pageSize, total) };
}

export const get = (key: OrgLevelKey, id: string) => getRow(ORG_LEVELS[key], id);

export async function create(key: OrgLevelKey, input: z.infer<typeof createOrgSchema>, actor: AuthUser, client: ClientInfo) {
  const level = ORG_LEVELS[key];
  await assertParent(level, input.parentId);
  await assertUnique(level, input);

  return prisma.$transaction(async (tx) => {
    const row = await delegate(key, tx).create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description,
        ...(level.parent ? { [level.parent.field]: input.parentId } : {}),
      },
      include: { ...level.include, _count: countSelect(level) },
    });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'ORGANISATION',
      description: `Création ${level.of} ${row.code} - ${row.name}`,
      entityType: capitalize(key), entityId: row.id, newData: snapshot(row, level),
    }, tx);
    return row;
  });
}

export async function update(key: OrgLevelKey, id: string, input: z.infer<typeof updateOrgSchema>, actor: AuthUser, client: ClientInfo) {
  const level = ORG_LEVELS[key];
  const before = await getRow(level, id);
  const parentField = level.parent?.field;
  const currentParent = parentField ? before[parentField] : undefined;
  const parentChanged = !!parentField && input.parentId !== undefined && input.parentId !== currentParent;

  if (parentChanged) await assertParent(level, input.parentId);
  await assertUnique(
    level,
    {
      code: input.code !== before.code ? input.code : undefined,
      name: input.name ?? (parentChanged ? before.name : undefined),
      parentId: input.parentId ?? currentParent,
    },
    id,
  );

  return prisma.$transaction(async (tx) => {
    // Changement de parent d'un élément déjà utilisé : refusé par trigger (HIERARCHIE_UTILISEE)
    const after = await delegate(key, tx).update({
      where: { id },
      data: {
        code: input.code,
        name: input.name,
        description: input.description === undefined ? undefined : input.description,
        ...(parentChanged ? { [parentField!]: input.parentId } : {}),
      },
      include: { ...level.include, _count: countSelect(level) },
    });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'ORGANISATION',
      description: `Modification ${level.of} ${after.code} - ${after.name}`,
      entityType: capitalize(key), entityId: id, oldData: snapshot(before, level), newData: snapshot(after, level),
    }, tx);
    return after;
  });
}

export async function setStatus(key: OrgLevelKey, id: string, status: RecordStatus, reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const level = ORG_LEVELS[key];
  const before = await getRow(level, id);
  if (before.status === status) return before;

  if (status === 'ACTIF' && level.parent) {
    // Réactivation impossible sous un parent désactivé
    const parent = await delegate(level.parent.level).findUnique({ where: { id: before[level.parent.field] } });
    if (parent?.status !== 'ACTIF') {
      throw AppError.conflict(`Réactivez d'abord ${ORG_LEVELS[level.parent.level].the} « ${parent?.name} »`);
    }
  }

  if (status === 'INACTIF') {
    // Départ d'une structure : ses équipements et licences doivent avoir été restitués ou réattribués
    const field = ({ department: 'departmentId', direction: 'directionId', unit: 'unitId', service: 'serviceId' } as const)[key as 'department' | 'direction' | 'unit' | 'service'];
    if (field) await assertNothingHeld({ [field]: id }, `${level.the} « ${before.name} »`);
  }

  return prisma.$transaction(async (tx) => {
    const after = await delegate(key, tx).update({
      where: { id },
      data: { status },
      include: { ...level.include, _count: countSelect(level) },
    });
    await writeAudit({
      actor, client, reason, category: 'ORGANISATION',
      action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION',
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} ${level.of} ${after.code} - ${after.name}`,
      entityType: capitalize(key), entityId: id, oldData: { status: before.status }, newData: { status },
    }, tx);
    return after;
  });
}

/** Suppression autorisée uniquement pour un élément jamais utilisé ; sinon : désactivation. */
export async function remove(key: OrgLevelKey, id: string, actor: AuthUser, client: ClientInfo) {
  const level = ORG_LEVELS[key];
  const row = await getRow(level, id);
  const used = Object.entries(level.counts)
    .map(([rel, label]) => ({ n: row._count?.[rel] ?? 0, label }))
    .filter((c) => c.n > 0);
  if (used.length) {
    throw AppError.conflict(
      `Impossible de supprimer ${level.the} « ${row.name} » : ${used.map((u) => `${u.n} ${u.label}`).join(', ')} y ${used.length > 1 || used[0].n > 1 ? 'sont rattachés' : 'est rattaché'}. Désactivez-${level.feminine ? 'la' : 'le'} plutôt.`,
    );
  }
  await prisma.$transaction(async (tx) => {
    await delegate(key, tx).delete({ where: { id } });
    await writeAudit({
      actor, client, action: 'SUPPRESSION', category: 'ORGANISATION',
      description: `Suppression ${level.of} ${row.code} - ${row.name}`,
      entityType: capitalize(key), entityId: id, oldData: snapshot(row, level),
    }, tx);
  });
}

/** Arborescence complète (listes déroulantes dépendantes, vue d'ensemble). */
export async function tree(activeOnly: boolean) {
  const status = activeOnly ? ('ACTIF' as const) : undefined;
  const base = { select: { id: true, code: true, name: true, status: true }, orderBy: { name: 'asc' as const } };
  return prisma.department.findMany({
    where: { status },
    ...base,
    select: {
      ...base.select,
      directions: {
        where: { status }, orderBy: base.orderBy,
        select: {
          ...base.select,
          units: {
            where: { status }, orderBy: base.orderBy,
            select: { ...base.select, services: { where: { status }, orderBy: base.orderBy, select: base.select } },
          },
        },
      },
    },
  });
}
