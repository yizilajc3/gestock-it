import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import {
  allocationIndicator, allocationQuery, createAllocation, createAllocationSchema, deleteAllocation, updateAllocation, updateAllocationSchema,
} from './allocations.service';

/**
 * Affectations : plan (prévu) et indicateur prévu / fait.
 *  GET    /         indicateur de l'exercice (lecture : tous les rôles)   stock.view
 *  POST   /         ajoute une ligne au plan                              allocations.manage
 *  PATCH  /:id      modifie la quantité prévue                            allocations.manage
 *  DELETE /:id      retire une ligne du plan                              allocations.manage
 */
export const allocationsRouter = Router();

allocationsRouter.get('/', requirePermission('stock.view'), async (req, res) => {
  res.json({ success: true, data: await allocationIndicator(allocationQuery.parse(req.query)) });
});

allocationsRouter.post('/', requirePermission('allocations.manage'), async (req, res) => {
  res.status(201).json({ success: true, data: await createAllocation(createAllocationSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

allocationsRouter.patch('/:id', requirePermission('allocations.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json({ success: true, data: await updateAllocation(id, updateAllocationSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

allocationsRouter.delete('/:id', requirePermission('allocations.manage'), async (req, res) => {
  await deleteAllocation(idParam.parse(req.params).id, currentUser(req), clientInfo(req));
  res.json({ success: true });
});
