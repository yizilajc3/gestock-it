import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';

/**
 * Rôles et matrice des permissions (consultation).
 * La matrice est définie dans src/config/permissions.ts et synchronisée par le seed :
 * elle n'est pas modifiable depuis l'interface afin de garantir les règles du cahier
 * des charges (Administrateur strictement en lecture seule, etc.). L'attribution
 * d'un rôle à un utilisateur se fait dans le module Utilisateurs.
 */
export const rolesRouter = Router();

rolesRouter.get('/', requirePermission('users.view'), async (_req, res) => {
  const [roles, permissions, counts] = await Promise.all([
    prisma.role.findMany({
      orderBy: { code: 'desc' },
      include: { permissions: { select: { permission: { select: { code: true } } } } },
    }),
    prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] }),
    prisma.user.groupBy({ by: ['roleId', 'status'], _count: { _all: true } }),
  ]);

  res.json({
    success: true,
    data: {
      roles: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        permissions: r.permissions.map((p) => p.permission.code).sort(),
        activeUsers: counts.find((c) => c.roleId === r.id && c.status === 'ACTIF')?._count._all ?? 0,
        inactiveUsers: counts.find((c) => c.roleId === r.id && c.status === 'INACTIF')?._count._all ?? 0,
      })),
      permissions: permissions.map((p) => ({ code: p.code, module: p.module, description: p.description })),
    },
  });
});
