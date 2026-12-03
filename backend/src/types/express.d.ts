import type { Budget, RoleCode } from '@prisma/client';
import type { PermissionCode } from '../config/permissions';

/** Utilisateur authentifié attaché à la requête par le middleware `authenticate`. */
export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: RoleCode;
  roleName: string;
  permissions: Set<PermissionCode>;
  /** Espaces budgétaires accessibles (les deux pour un Super Administrateur) */
  budgets: Budget[];
  mustChangePassword: boolean;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
