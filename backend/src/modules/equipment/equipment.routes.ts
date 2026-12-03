import { Router } from 'express';
import { assertBudget } from '../access/access';
import { requireAnyPermission, requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import {
  getEquipment, identifyEquipment, identifySchema, listEquipment, listEquipmentQuery, reassignEquipment, reassignSchema, returnEquipment, returnSchema,
} from './equipment.service';

/** Équipements affectés : consultation avec les mouvements ou l'état du stock, gestion par ceux qui font les sorties. */
export const equipmentRouter = Router();

equipmentRouter.get('/', requireAnyPermission('movements.view', 'stock.view'), async (req, res) => {
  res.json({ success: true, ...(await listEquipment(listEquipmentQuery.parse(req.query))) });
});

equipmentRouter.get('/:id', requireAnyPermission('movements.view', 'stock.view'), async (req, res) => {
  const data = await getEquipment(idParam.parse(req.params).id);
  assertBudget(currentUser(req), data.article.budget);
  res.json({ success: true, data });
});

equipmentRouter.patch('/:id/identification', requirePermission('exits.create'), async (req, res) => {
  res.json({ success: true, data: await identifyEquipment(idParam.parse(req.params).id, identifySchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

equipmentRouter.post('/:id/return', requirePermission('exits.create'), async (req, res) => {
  res.json({ success: true, data: await returnEquipment(idParam.parse(req.params).id, returnSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

equipmentRouter.post('/:id/reassign', requirePermission('exits.create'), async (req, res) => {
  res.status(201).json({ success: true, data: await reassignEquipment(idParam.parse(req.params).id, reassignSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});
