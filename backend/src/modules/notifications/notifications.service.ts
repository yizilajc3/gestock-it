import type { AlertType, Budget, NotificationLevel, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { PermissionCode } from '../../config/permissions';
import { AppError } from '../../utils/AppError';
import { pageMeta, paginate } from '../../utils/pagination';

export interface NotificationInput {
  level: NotificationLevel;
  title: string;
  message: string;
  link?: string;
  alertType?: AlertType;
}

/**
 * Notifie tous les utilisateurs actifs disposant d'une permission (par défaut :
 * notifications.view, que le Super Administrateur retire à qui ne doit pas les recevoir),
 * exceptions par utilisateur comprises. Avec `budgets`, seuls ceux qui ont accès à l'un
 * de ces budgets sont notifiés (un Super Administrateur a toujours accès aux deux).
 */
export async function notifyUsersWith(input: NotificationInput & { budgets?: Budget[] }, permission: PermissionCode = 'notifications.view', db: Prisma.TransactionClient = prisma) {
  const hasPermission: Prisma.UserWhereInput = {
    OR: [
      { role: { code: 'SUPER_ADMIN' } },
      { role: { permissions: { some: { permission: { code: permission } } } }, permissionOverrides: { none: { granted: false, permission: { code: permission } } } },
      { permissionOverrides: { some: { granted: true, permission: { code: permission } } } },
    ],
  };
  const budgets = input.budgets?.length ? input.budgets : null;
  const hasBudget: Prisma.UserWhereInput | undefined = budgets
    ? { OR: [{ role: { code: 'SUPER_ADMIN' } }, ...(budgets.includes('INVESTISSEMENT') ? [{ accessInvestment: true }] : []), ...(budgets.includes('EXPLOITATION') ? [{ accessOperating: true }] : [])] }
    : undefined;
  const users = await db.user.findMany({
    where: { status: 'ACTIF', AND: [hasPermission, ...(hasBudget ? [hasBudget] : [])] },
    select: { id: true },
  });
  if (!users.length) return 0;
  // Par lots : une seule requête pour des milliers de destinataires dépasserait max_allowed_packet
  let count = 0;
  for (let i = 0; i < users.length; i += 200) {
    const r = await db.notification.createMany({
      data: users.slice(i, i + 200).map((u) => ({ userId: u.id, level: input.level, title: input.title, message: input.message, link: input.link, alertType: input.alertType })),
    });
    count += r.count;
  }
  return count;
}

export async function listMine(userId: string, q: { page: number; pageSize: number; unread?: boolean }) {
  const where: Prisma.NotificationWhereInput = { userId, readAt: q.unread ? null : undefined };
  const [total, data, unread] = await prisma.$transaction([
    prisma.notification.count({ where }),
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...paginate(q.page, q.pageSize) }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { data, meta: pageMeta(q.page, q.pageSize, total), unread };
}

export async function markRead(userId: string, id: string) {
  // Un utilisateur ne peut marquer que SES notifications
  const { count } = await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
  if (!count && !(await prisma.notification.findFirst({ where: { id, userId } }))) throw AppError.notFound('Notification introuvable');
}

export async function markAllRead(userId: string) {
  const { count } = await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
  return count;
}
