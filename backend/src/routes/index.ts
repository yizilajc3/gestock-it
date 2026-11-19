import { Router } from 'express';
import { authenticate, requirePasswordChanged } from '../middlewares/authenticate';
import { authRouter } from '../modules/auth/auth.routes';
import { rolesRouter } from '../modules/roles/roles.routes';
import { usersRouter } from '../modules/users/users.routes';
import { healthRouter } from './health.routes';

/**
 * Routeur principal de l'API (/api).
 *
 *  - Public       : /health, /auth/login, /auth/refresh
 *  - Authentifié  : /auth/me, /auth/logout, /auth/change-password
 *  - Protégé      : tout le reste (authentification + mot de passe à jour + permission)
 */
export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);

// Toutes les routes métier montées après cette ligne exigent une session valide
const protectedRouter = Router();
protectedRouter.use(authenticate, requirePasswordChanged);
protectedRouter.use('/users', usersRouter);
protectedRouter.use('/roles', rolesRouter);

apiRouter.use(protectedRouter);
