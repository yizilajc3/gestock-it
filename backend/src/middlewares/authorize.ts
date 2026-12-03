import type { RequestHandler } from 'express';
import type { PermissionCode } from '../config/permissions';
import { AppError } from '../utils/AppError';

/**
 * Contrôle RBAC côté API : l'utilisateur doit posséder TOUTES les permissions listées.
 * C'est ce contrôle - et non le masquage des boutons dans React - qui protège les données.
 */
export function requirePermission(...required: PermissionCode[]): RequestHandler {
  return (req, _res, next) => {
    const user = req.user;
    if (!user) throw AppError.unauthorized();
    const missing = required.filter((p) => !user.permissions.has(p));
    if (missing.length) {
      throw new AppError(403, "Vous n'avez pas les droits nécessaires pour cette action", 'ACCES_REFUSE', { permissionsManquantes: missing });
    }
    next();
  };
}

/**
 * Variante : UNE des permissions listées suffit. Sert aux lectures partagées entre la
 * gestion et le pilotage (ex. la fiche de stock d'un profil de consultation restreint).
 */
export function requireAnyPermission(...accepted: PermissionCode[]): RequestHandler {
  return (req, _res, next) => {
    const user = req.user;
    if (!user) throw AppError.unauthorized();
    if (!accepted.some((p) => user.permissions.has(p))) {
      throw new AppError(403, "Vous n'avez pas les droits nécessaires pour cette action", 'ACCES_REFUSE', { permissionsAcceptees: accepted });
    }
    next();
  };
}
