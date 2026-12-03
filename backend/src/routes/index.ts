import { Router } from 'express';
import { authenticate, enforceBudget, requirePasswordChanged } from '../middlewares/authenticate';
import { alertsRouter } from '../modules/alerts/alerts.routes';
import { allocationsRouter } from '../modules/allocations/allocations.routes';
import { licensesRouter } from '../modules/licenses/licenses.routes';
import { analyticsRouter } from '../modules/analytics/analytics.routes';
import { articlesRouter } from '../modules/articles/articles.routes';
import { attachmentsRouter } from '../modules/attachments/attachments.routes';
import { auditRouter } from '../modules/audit/audit.routes';
import { authRouter } from '../modules/auth/auth.routes';
import { beneficiariesRouter } from '../modules/beneficiaries/beneficiaries.routes';
import {
  departmentsRouter, organizationRouter, servicesRouter, unitsRouter,
} from '../modules/organization/org.routes';
import {
  adjustmentsRouter, entriesRouter, exitsRouter, movementsRouter,
} from '../modules/movements/movements.routes';
import { reportsRouter } from '../modules/reports/reports.routes';
import { referentialOptionsRouter, referentialRouters } from '../modules/referentials/referentials.routes';
import { supplierOverviewRouter } from '../modules/suppliers/suppliers.routes';
import { equipmentRouter } from '../modules/equipment/equipment.routes';
import { notificationsRouter } from '../modules/notifications/notifications.routes';
import { rolesRouter } from '../modules/roles/roles.routes';
import { settingsRouter } from '../modules/settings/settings.routes';
import { situationsRouter } from '../modules/situations/situations.routes';
import { stockRouter } from '../modules/stock/stock.routes';
import { usersRouter } from '../modules/users/users.routes';
import { healthRouter } from './health.routes';
import { budgetsRouter } from '../modules/budgets/budgets.routes';
import { purchasesRouter } from '../modules/purchases/purchases.routes';
import { transfersRouter } from '../modules/transfers/transfers.routes';
import { importsRouter } from '../modules/imports/imports.routes';
import { backupsRouter } from '../modules/backups/backups.routes';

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
protectedRouter.use(authenticate, requirePasswordChanged, enforceBudget);
protectedRouter.use('/users', usersRouter);
protectedRouter.use('/roles', rolesRouter);
protectedRouter.use('/organization', organizationRouter);
protectedRouter.use('/departments', departmentsRouter);
protectedRouter.use('/units', unitsRouter);
protectedRouter.use('/services', servicesRouter);
protectedRouter.use('/beneficiaries', beneficiariesRouter);
protectedRouter.use('/referentials', referentialOptionsRouter);
// Fiche fournisseur (articles et mouvements) avant le CRUD du référentiel
protectedRouter.use('/suppliers', supplierOverviewRouter);
for (const [path, router] of Object.entries(referentialRouters)) protectedRouter.use(`/${path}`, router);
protectedRouter.use('/articles', articlesRouter);
protectedRouter.use('/attachments', attachmentsRouter);
protectedRouter.use('/entries', entriesRouter);
protectedRouter.use('/exits', exitsRouter);
protectedRouter.use('/adjustments', adjustmentsRouter);
protectedRouter.use('/movements', movementsRouter);
protectedRouter.use('/transfers', transfersRouter);
protectedRouter.use('/equipment', equipmentRouter);
protectedRouter.use('/stock', stockRouter);
protectedRouter.use('/situations', situationsRouter);
protectedRouter.use('/allocations', allocationsRouter);
protectedRouter.use('/budget-envelopes', budgetsRouter);
protectedRouter.use('/purchase-orders', purchasesRouter);
protectedRouter.use('/imports', importsRouter);
protectedRouter.use('/backups', backupsRouter);
protectedRouter.use('/licenses', licensesRouter);
protectedRouter.use('/analytics', analyticsRouter);
protectedRouter.use('/alerts', alertsRouter);
protectedRouter.use('/notifications', notificationsRouter);
protectedRouter.use('/settings', settingsRouter);
protectedRouter.use('/audit', auditRouter);
protectedRouter.use('/reports', reportsRouter);

apiRouter.use(protectedRouter);
