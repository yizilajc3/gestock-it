import type { Prisma, RecordStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import type { ClientInfo } from '../../utils/request';
import { stockHeldAt } from '../stock/locations';
import { writeAudit } from '../audit/audit.service';
import { REFERENTIALS, type ReferentialConfig, type ReferentialKey } from './referentials.config';

type Row = Record<string, unknown> & { id: string; status: RecordStatus; _count?: Record<string, number> };

/*
 * Accès générique aux délégués Prisma des 5 référentiels (mêmes conventions :
 * id, status, horodatage). Le typage est volontairement relâché ici et uniquement ici.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
interface Delegate {
  findMany(args: any): Promise<Row[]>;
  findUnique(args: any): Promise<Row | null>;
  findFirst(args: any): Promise<Row | null>;
  count(args: any): Promise<number>;
  create(args: any): Promise<Row>;
  update(args: any): Promise<Row>;
  delete(args: any): Promise<Row>;
}
const delegate = (key: ReferentialKey, db: Prisma.TransactionClient = prisma) => (db as any)[key] as Delegate;
/* eslint-enable @typescript-eslint/no-explicit-any */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const countSelect = (c: ReferentialConfig) => ({ select: Object.fromEntries(Object.keys(c.usage).map((k) => [k, true])) });
const withoutCount = ({ _count, id, createdAt, updatedAt, ...rest }: Row) => rest;

async function getRow(c: ReferentialConfig, id: string) {
  const row = await delegate(c.key).findUnique({ where: { id }, include: { _count: countSelect(c) } });
  if (!row) throw AppError.notFound(`${cap(c.label)} introuvable`);
  return row;
}

async function assertUnique(c: ReferentialConfig, data: Record<string, unknown>, excludeId?: string) {
  for (const u of c.uniqueFields) {
    const value = data[u.field];
    if (value === undefined || value === null || value === '') continue;
    const existing = await delegate(c.key).findFirst({
      where: {
        [u.field]: u.insensitive ? { equals: value } : value,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (existing) {
      throw AppError.conflict(`Ce ${u.label} est déjà utilisé par ${c.feminine ? 'une autre' : 'un autre'} ${c.label} (${c.describe(existing)})`);
    }
  }
}

export async function list(key: ReferentialKey, q: { page: number; pageSize: number; search?: string; status?: RecordStatus; sort?: string; order: 'asc' | 'desc' }) {
  const c = REFERENTIALS[key];
  const sort = q.sort && c.sortFields.includes(q.sort) ? q.sort : c.defaultSort;
  const terms = q.search?.split(/\s+/).filter(Boolean) ?? [];
  const where = {
    status: q.status,
    AND: terms.map((t) => ({ OR: c.searchFields.map((f) => ({ [f]: { contains: t } })) })),
  };
  const d = delegate(key);
  const [total, data] = await Promise.all([
    d.count({ where }),
    d.findMany({ where, include: { _count: countSelect(c) }, orderBy: [{ [sort]: q.order }, { id: 'asc' }], ...paginate(q.page, q.pageSize) }),
  ]);
  return { data, meta: pageMeta(q.page, q.pageSize, total) };
}

export const get = (key: ReferentialKey, id: string) => getRow(REFERENTIALS[key], id);

export async function create(key: ReferentialKey, body: unknown, actor: AuthUser, client: ClientInfo) {
  const c = REFERENTIALS[key];
  const data = c.create.parse(body) as Record<string, unknown>;
  await assertUnique(c, data);
  return prisma.$transaction(async (tx) => {
    const row = await delegate(key, tx).create({ data, include: { _count: countSelect(c) } });
    await writeAudit({
      actor, client, action: 'CREATION', category: 'REFERENTIEL',
      description: `Création ${c.of} ${c.describe(row)}`,
      entityType: cap(key), entityId: row.id, newData: withoutCount(row) as Prisma.InputJsonValue,
    }, tx);
    return row;
  });
}

export async function update(key: ReferentialKey, id: string, body: unknown, actor: AuthUser, client: ClientInfo) {
  const c = REFERENTIALS[key];
  const data = c.update.parse(body) as Record<string, unknown>;
  const before = await getRow(c, id);
  await assertUnique(c, data, id);
  return prisma.$transaction(async (tx) => {
    const after = await delegate(key, tx).update({ where: { id }, data, include: { _count: countSelect(c) } });
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'REFERENTIEL',
      description: `Modification ${c.of} ${c.describe(after)}`,
      entityType: cap(key), entityId: id,
      oldData: withoutCount(before) as Prisma.InputJsonValue, newData: withoutCount(after) as Prisma.InputJsonValue,
    }, tx);
    return after;
  });
}

export async function setStatus(key: ReferentialKey, id: string, status: RecordStatus, reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const c = REFERENTIALS[key];
  const before = await getRow(c, id);
  if (before.status === status) return before;
  if (key === 'storageLocation' && status === 'INACTIF') await assertLocationEmpty(id, before, 'désactiver');
  return prisma.$transaction(async (tx) => {
    const after = await delegate(key, tx).update({ where: { id }, data: { status }, include: { _count: countSelect(c) } });
    await writeAudit({
      actor, client, reason, category: 'REFERENTIEL',
      action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION',
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} ${c.of} ${c.describe(after)}`,
      entityType: cap(key), entityId: id, oldData: { status: before.status }, newData: { status },
    }, tx);
    return after;
  });
}

/** Suppression d'un élément jamais utilisé ; sinon : désactivation. */
export async function remove(key: ReferentialKey, id: string, actor: AuthUser, client: ClientInfo) {
  const c = REFERENTIALS[key];
  const row = await getRow(c, id);
  if (key === 'storageLocation') await assertLocationEmpty(id, row, 'supprimer');
  const used = Object.entries(c.usage).map(([rel, label]) => ({ n: row._count?.[rel] ?? 0, label })).filter((u) => u.n > 0);
  if (used.length) {
    throw AppError.conflict(
      `Impossible de supprimer ${c.the} « ${c.describe(row)} » : ${used.map((u) => `${u.n} ${u.label}`).join(' et ')} y font référence. Désactivez-${c.feminine ? 'la' : 'le'} plutôt.`,
    );
  }
  await prisma.$transaction(async (tx) => {
    await delegate(key, tx).delete({ where: { id } });
    await writeAudit({
      actor, client, action: 'SUPPRESSION', category: 'REFERENTIEL',
      description: `Suppression ${c.of} ${c.describe(row)}`,
      entityType: cap(key), entityId: id, oldData: withoutCount(row) as Prisma.InputJsonValue,
    }, tx);
  });
}

/** Tous les référentiels actifs en un appel (listes déroulantes du formulaire article). */
export async function options() {
  const active = { where: { status: 'ACTIF' as const }, orderBy: { name: 'asc' as const } };
  const [categories, brands, unitsOfMeasure, suppliers, storageLocations] = await Promise.all([
    prisma.category.findMany({ ...active, select: { id: true, name: true, defaultNature: true } }),
    prisma.brand.findMany({ ...active, select: { id: true, name: true } }),
    prisma.unitOfMeasure.findMany({ ...active, select: { id: true, name: true, abbreviation: true } }),
    prisma.supplier.findMany({ ...active, select: { id: true, name: true } }),
    prisma.storageLocation.findMany({ ...active, select: { id: true, name: true, isDefault: true } }),
  ]);
  return { categories, brands, unitsOfMeasure, suppliers, storageLocations };
}

/** Un emplacement qui détient du stock, ou l'emplacement par défaut, ne se désactive ni ne se supprime. */
async function assertLocationEmpty(id: string, row: Record<string, unknown>, verb: string) {
  if (row.isDefault) throw AppError.conflict(`Impossible de ${verb} l'emplacement par défaut « ${String(row.name)} » : choisissez d'abord un autre emplacement par défaut`);
  const held = await stockHeldAt(id);
  if (held.quantity > 0) {
    throw AppError.conflict(`Impossible de ${verb} « ${String(row.name)} » : il contient encore ${held.quantity} unité(s) de ${held.articles} article(s). Transférez d'abord ce stock vers un autre emplacement`);
  }
}
