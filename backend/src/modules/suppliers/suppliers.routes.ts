import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { idParam } from '../../utils/schemas';
import { supplierMovements, supplierMovementsQuery, supplierOverview, supplierOverviewQuery } from './suppliers.service';

/**
 * Fiche fournisseur (lecture seule), montée sur /suppliers avant le CRUD du référentiel :
 * GET /suppliers/:id/overview et GET /suppliers/:id/movements.
 */
export const supplierOverviewRouter = Router();

supplierOverviewRouter.get('/:id/overview', requirePermission('referentials.view', 'articles.view'), async (req, res) => {
  res.json({ success: true, data: await supplierOverview(idParam.parse(req.params).id, supplierOverviewQuery.parse(req.query)) });
});

supplierOverviewRouter.get('/:id/movements', requirePermission('referentials.view', 'movements.view'), async (req, res) => {
  res.json({ success: true, ...(await supplierMovements(idParam.parse(req.params).id, supplierMovementsQuery.parse(req.query))) });
});
