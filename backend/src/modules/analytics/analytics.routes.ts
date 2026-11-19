import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { getSetting } from '../settings/settings.service';
import * as analytics from './analytics.service';
import { periodQuery, resolvePeriod } from './period';

export const analyticsRouter = Router();

async function period(query: unknown) {
  return resolvePeriod(periodQuery.parse(query), String(await getSetting('app.timezone')));
}

/** Tableau de bord : indicateurs + 7 graphiques, filtrés par période. */
analyticsRouter.get('/dashboard', requirePermission('dashboard.view'), async (req, res) => {
  res.json({ success: true, data: await analytics.dashboard(await period(req.query)) });
});
