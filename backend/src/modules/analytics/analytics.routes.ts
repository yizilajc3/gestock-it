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

/** Analyse des consommations : classements, organisation, bénéficiaires, évolution 15 jours, hausses. */
analyticsRouter.get('/consumption', requirePermission('statistics.view'), async (req, res) => {
  const p = await period(req.query);
  const last15 = resolvePeriod({ period: 'custom', from: shiftDays(p.toDate, -14), to: p.toDate, budget: p.budget }, p.timezone);
  res.json({ success: true, data: await analytics.consumption(p, last15) });
});

function shiftDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
