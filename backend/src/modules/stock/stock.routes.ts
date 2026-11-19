import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { integrityCheck, stockState, stockStateQuery } from './stock.service';

export const stockRouter = Router();

/** État du stock (période facultative). */
stockRouter.get('/state', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, ...(await stockState(stockStateQuery.parse(req.query))) });
});

/** Contrôle de cohérence soldes / mouvements. */
stockRouter.get('/integrity', requirePermission('stock.view'), async (_req, res) => {
  res.json({ success: true, data: await integrityCheck() });
});
