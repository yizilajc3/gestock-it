import type { Budget, Prisma, RoleCode } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';
import { budgetEnum, BUDGET_LABELS } from '../../utils/budget';
import type { ClientInfo } from '../../utils/request';
import { accessInclude, allowedBudgets, effectivePermissions, RESERVED } from '../access/access';
import { writeAudit } from '../audit/audit.service';

/**
 * Accès d'un utilisateur, attribués par le Super Administrateur : droits ajoutés ou retirés
 * par rapport à son rôle, et budgets accessibles. Les permissions d'administration restent
 * celles du rôle ; un Super Administrateur garde toujours tous les droits et les deux budgets.
 */

export const accessSchema = z.object({
  /** Droits effectifs voulus ; l'écart avec le rôle devient des exceptions */
  permissions: z.array(z.string().max(100)).max(200),
  budgets: z.array(budgetEnum).min(1, 'Choisissez au moins un budget').max(2),
});

async function loadUser(id: string, db: Prisma.TransactionClient = prisma) {
  const u = await db.user.findUnique({ where: { id }, include: accessInclude });
  if (!u) throw AppError.notFound('Utilisateur introuvable');
  return u;
}

export async function getAccess(id: string) {
  const u = await loadUser(id);
  const catalog = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });
  const overrides = u.permissionOverrides.filter((o) => !RESERVED.has(o.permission.code));
  return {
    user: { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: { code: u.role.code, name: u.role.name } },
    superAdmin: u.role.code === 'SUPER_ADMIN',
    rolePermissions: u.role.permissions.map((rp) => rp.permission.code).sort(),
    effective: effectivePermissions(u),
    added: overrides.filter((o) => o.granted).map((o) => o.permission.code).sort(),
    removed: overrides.filter((o) => !o.granted).map((o) => o.permission.code).sort(),
    budgets: allowedBudgets(u),
    catalog: catalog.map((p) => ({ code: p.code, module: p.module, description: p.description, reserved: RESERVED.has(p.code) })),
  };
}

export async function setAccess(id: string, input: z.infer<typeof accessSchema>, actor: AuthUser, client: ClientInfo) {
  const before = await getAccess(id);
  if (before.superAdmin) {
    throw AppError.badRequest('Un Super Administrateur a toujours tous les droits et les deux budgets : changez d’abord son rôle');
  }
  const byCode = new Map(before.catalog.map((p) => [p.code, p]));
  const unknown = input.permissions.filter((c) => !byCode.has(c));
  if (unknown.length) throw AppError.badRequest(`Permission(s) inconnue(s) : ${unknown.join(', ')}`);

  const role = new Set(before.rolePermissions);
  const wanted = new Set(input.permissions);
  // Les permissions d'administration suivent toujours le rôle
  for (const code of RESERVED) { if (role.has(code)) wanted.add(code); else wanted.delete(code); }
  const grants = [...wanted].filter((c) => !role.has(c)).sort();
  const revokes = [...role].filter((c) => !wanted.has(c)).sort();
  const budgets = [...new Set(input.budgets)] as Budget[];

  const ids = new Map((await prisma.permission.findMany({ where: { code: { in: [...grants, ...revokes] } }, select: { id: true, code: true } })).map((p) => [p.code, p.id]));
  await prisma.$transaction(async (tx) => {
    await tx.userPermissionOverride.deleteMany({ where: { userId: id } });
    if (grants.length || revokes.length) {
      await tx.userPermissionOverride.createMany({
        data: [
          ...grants.map((c) => ({ userId: id, permissionId: ids.get(c)!, granted: true, createdById: actor.id })),
          ...revokes.map((c) => ({ userId: id, permissionId: ids.get(c)!, granted: false, createdById: actor.id })),
        ],
      });
    }
    await tx.user.update({ where: { id }, data: { accessInvestment: budgets.includes('INVESTISSEMENT'), accessOperating: budgets.includes('EXPLOITATION') } });
    const label = (list: string[]) => (list.length ? list.join(', ') : 'aucun');
    await writeAudit({
      actor, client, action: 'MODIFICATION', category: 'UTILISATEUR',
      description: `Accès de ${before.user.email} : droits ajoutés ${label(grants)} ; retirés ${label(revokes)} ; budgets ${budgets.map((b) => BUDGET_LABELS[b]).join(' et ')}`,
      entityType: 'User', entityId: id,
      oldData: { ajoutes: before.added, retires: before.removed, budgets: before.budgets },
      newData: { ajoutes: grants, retires: revokes, budgets },
    }, tx);
  });
  return getAccess(id);
}

/**
 * Après un changement de rôle : les exceptions devenues sans objet disparaissent (droit
 * ajouté que le nouveau rôle donne déjà, droit retiré qu'il ne donne pas). Un nouveau
 * Super Administrateur retrouve tous les droits et les deux budgets.
 */
export async function normalizeAfterRoleChange(tx: Prisma.TransactionClient, userId: string, role: RoleCode) {
  if (role === 'SUPER_ADMIN') {
    await tx.userPermissionOverride.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { accessInvestment: true, accessOperating: true } });
    return;
  }
  const inRole = { permission: { roles: { some: { role: { code: role } } } } };
  await tx.userPermissionOverride.deleteMany({ where: { userId, OR: [{ granted: true, ...inRole }, { granted: false, NOT: inRole }] } });
}
