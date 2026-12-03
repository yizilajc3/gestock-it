import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middlewares/authorize';
import { budgetEnum } from '../../utils/budget';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import { assertBudget } from '../access/access';
import {
  cancelOrder, closeOrder, closeOrderSchema, createOrder, createOrderSchema, getOrder, listOrders, listOrdersQuery, replenishment,
} from './purchases.service';

/** Commandes fournisseurs : consultation avec les mouvements, gestion par ceux qui réceptionnent. */
export const purchasesRouter = Router();

purchasesRouter.get('/replenishment', requirePermission('movements.view'), async (req, res) => {
  const { budget } = z.object({ budget: budgetEnum }).parse(req.query);
  assertBudget(currentUser(req), budget);
  res.json({ success: true, data: await replenishment(budget) });
});

purchasesRouter.get('/', requirePermission('movements.view'), async (req, res) => {
  res.json({ success: true, ...(await listOrders(listOrdersQuery.parse(req.query))) });
});

purchasesRouter.get('/:id', requirePermission('movements.view'), async (req, res) => {
  res.json({ success: true, data: await getOrder(idParam.parse(req.params).id, currentUser(req)) });
});

purchasesRouter.post('/', requirePermission('entries.create'), async (req, res) => {
  res.status(201).json({ success: true, data: await createOrder(createOrderSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

purchasesRouter.post('/:id/close', requirePermission('entries.create'), async (req, res) => {
  res.json({ success: true, data: await closeOrder(idParam.parse(req.params).id, closeOrderSchema.parse(req.body).reason, currentUser(req), clientInfo(req)) });
});

purchasesRouter.post('/:id/cancel', requirePermission('entries.create'), async (req, res) => {
  res.json({ success: true, data: await cancelOrder(idParam.parse(req.params).id, closeOrderSchema.parse(req.body).reason, currentUser(req), clientInfo(req)) });
});
