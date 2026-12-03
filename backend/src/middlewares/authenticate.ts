import type { RequestHandler } from 'express';
import { prisma } from '../config/prisma';
import type { PermissionCode } from '../config/permissions';
import { AppError } from '../utils/AppError';
import { verifyAccessToken } from '../utils/tokens';
import { accessInclude, allowedBudgets, assertBudget, effectivePermissions } from '../modules/access/access';
import { BUDGETS } from '../utils/budget';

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
      user: { include: accessInclude },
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
    // Droits du rôle, ajustés des exceptions propres à l'utilisateur
    permissions: new Set<PermissionCode>(effectivePermissions(user)),
    budgets: allowedBudgets(user),
    mustChangePassword: user.mustChangePassword,
    sessionId: session.id,
  };
  next();
};

/**
 * Espaces budgétaires : un utilisateur limité à un budget ne voit et ne touche que celui-ci.
 * Sans budget demandé, le sien est imposé aux consultations (listes, situations, rapports) ;
 * un autre budget, en paramètre ou dans le corps de la requête, est refusé.
 * Les fiches et les bons lus par identifiant sont contrôlés par leur propre budget.
 */
export const enforceBudget: RequestHandler = (req, _res, next) => {
  const user = req.user;
  if (!user || user.budgets.length === BUDGETS.length) return next();
  const q = req.query as Record<string, unknown>;
  if (typeof q.budget === 'string' && q.budget) assertBudget(user, q.budget as (typeof BUDGETS)[number]);
  else Object.defineProperty(req, 'query', { value: { ...q, budget: user.budgets[0] }, writable: true, configurable: true, enumerable: true });
  const body = req.body as { budget?: unknown } | undefined;
  if (body && typeof body.budget === 'string' && body.budget) assertBudget(user, body.budget as (typeof BUDGETS)[number]);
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
