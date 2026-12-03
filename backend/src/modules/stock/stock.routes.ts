import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requirePermission } from '../../middlewares/authorize';
import { integrityCheck, stockState, stockStateQuery } from './stock.service';
import { idParam } from '../../utils/schemas';
import { articleLocations, locationStock, locationStockQuery } from './locations';

export const stockRouter = Router();

/** État du stock (période facultative). */
stockRouter.get('/state', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, ...(await stockState(stockStateQuery.parse(req.query))) });
});

/** Contrôle de cohérence soldes / mouvements. */
stockRouter.get('/integrity', requirePermission('stock.view'), async (_req, res) => {
  res.json({ success: true, data: await integrityCheck() });
});

/** Stock par emplacement : une ligne par article et emplacement, résumé par emplacement. */
stockRouter.get('/locations', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, ...(await locationStock(locationStockQuery.parse(req.query))) });
});

/** Répartition du stock d'un article entre les emplacements. */
stockRouter.get('/articles/:id/locations', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, data: await articleLocations(idParam.parse(req.params).id) });
});

/** Quantités d'une liste d'articles dans un emplacement (saisie des bons). */
stockRouter.get('/location-quantities', requirePermission('stock.view'), async (req, res) => {
  const q = z.object({
    locationId: z.uuid('Emplacement invalide'),
    articleIds: z.string().max(8000).transform((s) => s.split(',').filter(Boolean)).pipe(z.array(z.uuid()).max(200)),
  }).parse(req.query);
  const rows = await prisma.stockLocationBalance.findMany({ where: { locationId: q.locationId, articleId: { in: q.articleIds } }, select: { articleId: true, quantity: true } });
  res.json({ success: true, data: Object.fromEntries(q.articleIds.map((id) => [id, rows.find((r) => r.articleId === id)?.quantity ?? 0])) });
});
