import type { RequestHandler } from 'express';
import { prisma } from '../config/prisma';
import type { PermissionCode } from '../config/permissions';
import { AppError } from '../utils/AppError';
import { verifyAccessToken } from '../utils/tokens';

/**
 * Vérifie le jeton d'accès (en-tête Authorization: Bearer) ET l'état réel en base :
 * session non révoquée et non expirée, compte actif. Les droits sont relus en base
 * à chaque requête : une désactivation ou un changement de rôle s'applique immédiatement.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization');
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) throw AppError.unauthorized();

  const payload = verifyAccessToken(token);
  if (!payload) throw new AppError(401, 'Session expirée, veuillez vous reconnecter', 'JETON_INVALIDE');

  const session = await prisma.userSession.findUnique({
    where: { id: payload.sid },
    include: {
      user: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
    },
  });

  if (!session || session.userId !== payload.sub || session.revokedAt || session.expiresAt <= new Date()) {
    throw new AppError(401, 'Session expirée, veuillez vous reconnecter', 'SESSION_INVALIDE');
  }
  const { user } = session;
  if (user.status !== 'ACTIF') {
    throw new AppError(401, 'Ce compte est désactivé', 'COMPTE_DESACTIVE');
  }

  req.user = {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role.code,
    roleName: user.role.name,
    permissions: new Set(user.role.permissions.map((rp) => rp.permission.code as PermissionCode)),
    mustChangePassword: user.mustChangePassword,
    sessionId: session.id,
  };
  next();
};

/**
 * Bloque toute action métier tant que le mot de passe provisoire n'a pas été changé.
 * Appliqué à toutes les routes protégées SAUF /auth/me, /auth/change-password et /auth/logout.
 */
export const requirePasswordChanged: RequestHandler = (req, _res, next) => {
  if (req.user?.mustChangePassword) {
    throw new AppError(403, 'Vous devez changer votre mot de passe avant de continuer', 'MOT_DE_PASSE_A_CHANGER');
  }
  next();
};
