import { Router } from 'express';
import { assertBudget } from '../access/access';
import { currentUser } from '../../utils/request';
import { requirePermission } from '../../middlewares/authorize';
import { idParam } from '../../utils/schemas';
import {
  articleCard, articleCardQuery, entriesSituation, exerciseYears, entriesSituationQuery, exitsSituation, exitsSituationQuery,
} from './situations.service';

/** Situations d'état par budget (lecture : tous les rôles qui consultent le stock). */
export const situationsRouter = Router();

/** Exercices proposés dans les sélecteurs (du plus récent au plus ancien). */
situationsRouter.get('/years', requirePermission('stock.view'), async (_req, res) => {
  res.json({ success: true, data: await exerciseYears() });
});

situationsRouter.get('/entries', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, data: await entriesSituation(entriesSituationQuery.parse(req.query)) });
});

situationsRouter.get('/exits', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, data: await exitsSituation(exitsSituationQuery.parse(req.query)) });
});

situationsRouter.get('/article/:id', requirePermission('stock.view'), async (req, res) => {
  const data = await articleCard(idParam.parse(req.params).id, articleCardQuery.parse(req.query));
  assertBudget(currentUser(req), data.article.budget);
  res.json({ success: true, data });
});
