import type { Prisma, RoleCode } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';
import { hashPassword } from '../../utils/password';
import type { ClientInfo } from '../../utils/request';
import { generateTemporaryPassword } from '../../utils/tokens';
import { writeAudit } from '../audit/audit.service';
import type { createUserSchema, listUsersQuery, updateUserSchema } from './users.schemas';
import { normalizeAfterRoleChange } from './users.access';

/** Champs exposés : jamais le hachage du mot de passe. */
const publicSelect = {
  id: true, email: true, firstName: true, lastName: true, phone: true, status: true,
  mustChangePassword: true, lastLoginAt: true, lockedUntil: true, createdAt: true, updatedAt: true,
  role: { select: { code: true, name: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true } },
  // Accès propres à l'utilisateur (budgets, nombre d'exceptions de droits)
  accessInvestment: true, accessOperating: true,
  _count: { select: { permissionOverrides: true } },
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicSelect }>;

const snapshot = (u: PublicUser) => ({
  email: u.email, firstName: u.firstName, lastName: u.lastName, phone: u.phone, role: u.role.code, status: u.status,
});

async function roleId(code: RoleCode) {
  return (await prisma.role.findUniqueOrThrow({ where: { code } })).id;
}

/** Empêche de laisser l'application sans Super Administrateur actif. */
async function assertNotLastSuperAdmin(user: PublicUser, tx: Prisma.TransactionClient) {
  if (user.role.code !== 'SUPER_ADMIN' || user.status !== 'ACTIF') return;
  const others = await tx.user.count({ where: { role: { code: 'SUPER_ADMIN' }, status: 'ACTIF', id: { not: user.id } } });
  if (others === 0) {
    throw AppError.conflict('Opération impossible : il doit rester au moins un Super Administrateur actif');
  }
}

export async function listUsers(q: z.infer<typeof listUsersQuery>) {
  const where: Prisma.UserWhereInput = {
    status: q.status,
    role: q.role ? { code: q.role } : undefined,
    OR: q.search
      ? [
          { email: { contains: q.search } },
          { firstName: { contains: q.search } },
          { lastName: { contains: q.search } },
        ]
      : undefined,
  };
  const orderBy: Prisma.UserOrderByWithRelationInput[] =
    q.sort === 'lastName' ? [{ lastName: q.order }, { firstName: q.order }] : [{ [q.sort]: { sort: q.order, nulls: 'last' } }];

  const [total, data] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({ where, orderBy, select: publicSelect, ...paginate(q.page, q.pageSize) }),
  ]);
  return { data, meta: pageMeta(q.page, q.pageSize, total) };
}

export async function getUser(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: publicSelect });
  if (!user) throw AppError.notFound('Utilisateur introuvable');
  return user;
}

export async function createUser(input: z.infer<typeof createUserSchema>, actor: AuthUser, client: ClientInfo) {
  if (await prisma.user.findUnique({ where: { email: input.email } })) {
    throw AppError.conflict('Un utilisateur utilise déjà cette adresse email');
  }
  const temporaryPassword = input.password ? null : generateTemporaryPassword();
  const passwordHash = await hashPassword(input.password ?? temporaryPassword!);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        email: input.email, firstName: input.firstName, lastName: input.lastName, phone: input.phone,
        roleId: await roleId(input.role), passwordHash, mustChangePassword: true, createdById: actor.id,
      },
      select: publicSelect,
    });
    await writeAudit({
      actor, action: 'CREATION', category: 'UTILISATEUR', client,
      description: `Création de l'utilisateur ${created.email} (${created.role.name})`,
      entityType: 'User', entityId: created.id, newData: snapshot(created),
    }, tx);
    return created;
  });

  return { user, temporaryPassword };
}

export async function updateUser(id: string, input: z.infer<typeof updateUserSchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getUser(id);

  if (input.role && input.role !== before.role.code && id === actor.id) {
    throw AppError.forbidden('Vous ne pouvez pas modifier votre propre rôle');
  }
  if (input.email && input.email !== before.email && (await prisma.user.findUnique({ where: { email: input.email } }))) {
    throw AppError.conflict('Un utilisateur utilise déjà cette adresse email');
  }

  return prisma.$transaction(async (tx) => {
    if (input.role && input.role !== before.role.code) await assertNotLastSuperAdmin(before, tx);

    const after = await tx.user.update({
      where: { id },
      data: {
        email: input.email, firstName: input.firstName, lastName: input.lastName, phone: input.phone,
        roleId: input.role ? await roleId(input.role) : undefined,
      },
      select: publicSelect,
    });
    if (input.role && input.role !== before.role.code) await normalizeAfterRoleChange(tx, id, input.role);
    await writeAudit({
      actor, action: 'MODIFICATION', category: 'UTILISATEUR', client,
      description: input.role && input.role !== before.role.code
        ? `Modification de ${after.email} : rôle ${before.role.name} → ${after.role.name}`
        : `Modification de l'utilisateur ${after.email}`,
      entityType: 'User', entityId: id, oldData: snapshot(before), newData: snapshot(after),
    }, tx);
    return after;
  });
}

export async function setUserStatus(id: string, status: 'ACTIF' | 'INACTIF', reason: string | undefined, actor: AuthUser, client: ClientInfo) {
  const before = await getUser(id);
  if (before.status === status) return before;
  if (id === actor.id && status === 'INACTIF') throw AppError.forbidden('Vous ne pouvez pas désactiver votre propre compte');

  return prisma.$transaction(async (tx) => {
    if (status === 'INACTIF') {
      await assertNotLastSuperAdmin(before, tx);
      // Désactivation = déconnexion immédiate de toutes ses sessions
      await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'DESACTIVATION' } });
    }
    const after = await tx.user.update({
      where: { id },
      data: { status, ...(status === 'ACTIF' ? { failedLoginCount: 0, lockedUntil: null } : {}) },
      select: publicSelect,
    });
    await writeAudit({
      actor, action: status === 'ACTIF' ? 'ACTIVATION' : 'DESACTIVATION', category: 'UTILISATEUR', client, reason,
      description: `${status === 'ACTIF' ? 'Réactivation' : 'Désactivation'} de l'utilisateur ${after.email}`,
      entityType: 'User', entityId: id, oldData: { status: before.status }, newData: { status: after.status },
    }, tx);
    return after;
  });
}

/** Réinitialisation par un administrateur : mot de passe provisoire + déconnexion de toutes les sessions. */
export async function resetPassword(id: string, actor: AuthUser, client: ClientInfo) {
  const user = await getUser(id);
  if (id === actor.id) throw AppError.forbidden('Utilisez « Changer mon mot de passe » pour votre propre compte');

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date() },
    });
    await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'ADMINISTRATEUR' } });
    await writeAudit({
      actor, action: 'CHANGEMENT_MOT_DE_PASSE', category: 'UTILISATEUR', client,
      description: `Réinitialisation du mot de passe de ${user.email} par un administrateur`,
      entityType: 'User', entityId: id,
    }, tx);
  });
  return { temporaryPassword };
}
