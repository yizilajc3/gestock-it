import type { Budget, Prisma } from '@prisma/client';
import { PERMISSIONS, type PermissionCode } from '../../config/permissions';
import type { AuthUser } from '../../types/express';
import { AppError } from '../../utils/AppError';

/**
 * Droits effectifs d'un utilisateur = droits de son rôle, plus les permissions que le
 * Super Administrateur lui a ajoutées, moins celles qu'il lui a retirées. Un Super
 * Administrateur a toujours tous les droits et les deux budgets. Les permissions du module
 * Administration (comptes, rôles, paramètres, email) ne s'ajoutent ni ne se retirent par
 * utilisateur : personne d'autre ne peut ainsi s'octroyer des droits.
 */

export const RESERVED_MODULE = 'Administration';
export const RESERVED: ReadonlySet<string> = new Set(Object.values(PERMISSIONS).filter((p) => p.module === RESERVED_MODULE).map((p) => p.code));
export const BUDGET_NAMES: Record<Budget, string> = { INVESTISSEMENT: "budget d'investissement", EXPLOITATION: "budget d'exploitation" };

export const accessInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  permissionOverrides: { include: { permission: true } },
} satisfies Prisma.UserInclude;
export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof accessInclude }>;

export function effectivePermissions(u: UserWithAccess): PermissionCode[] {
  const set = new Set<string>(u.role.permissions.map((rp) => rp.permission.code));
  if (u.role.code !== 'SUPER_ADMIN') {
    for (const o of u.permissionOverrides) {
      if (RESERVED.has(o.permission.code)) continue;
      if (o.granted) set.add(o.permission.code);
      else set.delete(o.permission.code);
    }
  }
  return [...set].sort() as PermissionCode[];
}

export function allowedBudgets(u: { accessInvestment: boolean; accessOperating: boolean; role: { code: string } }): Budget[] {
  if (u.role.code === 'SUPER_ADMIN') return ['INVESTISSEMENT', 'EXPLOITATION'];
  const list: Budget[] = [];
  if (u.accessInvestment) list.push('INVESTISSEMENT');
  if (u.accessOperating) list.push('EXPLOITATION');
  return list;
}

/** Refus clair si l'utilisateur n'a pas accès au budget (null = ancien bon mélangeant les deux). */
export function assertBudget(user: Pick<AuthUser, 'budgets'>, budget: Budget | null | undefined | Budget[]) {
  const wanted = Array.isArray(budget) ? budget : budget === null ? (['INVESTISSEMENT', 'EXPLOITATION'] as Budget[]) : budget ? [budget] : [];
  const refused = wanted.filter((b) => !user.budgets.includes(b));
  if (refused.length) {
    throw new AppError(403, `Vous n'avez pas accès au ${BUDGET_NAMES[refused[0]]}`, 'BUDGET_INTERDIT');
  }
}
