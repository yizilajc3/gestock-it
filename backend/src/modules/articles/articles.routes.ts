import { Router } from 'express';
import { requireAnyPermission, requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam, statusBody } from '../../utils/schemas';
import { createArticleSchema, listArticlesQuery, lookupQuery, summaryQuery, updateArticleSchema } from './articles.schemas';
import * as articles from './articles.service';
import { assertBudget } from '../access/access';

/**
 * Articles. Pas de suppression : un article est désactivé (traçabilité de l'historique).
 * L'Administrateur (lecture seule) n'a accès qu'aux routes GET.
 */
export const articlesRouter = Router();

articlesRouter.get('/', requirePermission('articles.view'), async (req, res) => {
  res.json({ success: true, ...(await articles.list(listArticlesQuery.parse(req.query))) });
});

articlesRouter.get('/summary', requirePermission('articles.view'), async (req, res) => {
  res.json({ success: true, data: await articles.stateSummary(summaryQuery.parse(req.query).budget) });
});

// Recherche d'article : saisie des bons, et choix de l'article d'une fiche de stock
articlesRouter.get('/lookup', requireAnyPermission('articles.view', 'stock.view'), async (req, res) => {
  const { q, limit, budget } = lookupQuery.parse(req.query);
  res.json({ success: true, data: await articles.lookup(q, limit, budget) });
});

articlesRouter.get('/:id', requirePermission('articles.view'), async (req, res) => {
  const data = await articles.get(idParam.parse(req.params).id);
  assertBudget(currentUser(req), data.budget);
  res.json({ success: true, data });
});

articlesRouter.post('/', requirePermission('articles.create'), async (req, res) => {
  const data = await articles.create(createArticleSchema.parse(req.body), currentUser(req), clientInfo(req));
  res.status(201).json({ success: true, data });
});

articlesRouter.patch('/:id', requirePermission('articles.update'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json({ success: true, data: await articles.update(id, updateArticleSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

articlesRouter.patch('/:id/status', requirePermission('articles.deactivate'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status, reason } = statusBody.parse(req.body);
  res.json({ success: true, data: await articles.setStatus(id, status, reason, currentUser(req), clientInfo(req)) });
});
