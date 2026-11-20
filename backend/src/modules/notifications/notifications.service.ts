import type { AlertType, NotificationLevel, Prisma } from '@prisma/client';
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

/** Notifie tous les utilisateurs actifs disposant d'une permission (par défaut : alerts.view). */
export async function notifyUsersWith(input: NotificationInput, permission: PermissionCode = 'alerts.view', db: Prisma.TransactionClient = prisma) {
  const users = await db.user.findMany({
    where: { status: 'ACTIF', role: { permissions: { some: { permission: { code: permission } } } } },
    select: { id: true },
  });
  if (!users.length) return 0;
  const { count } = await db.notification.createMany({
    data: users.map((u) => ({ userId: u.id, level: input.level, title: input.title, message: input.message, link: input.link, alertType: input.alertType })),
  });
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
