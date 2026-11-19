import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam, statusBody } from '../../utils/schemas';
import {
  createBeneficiarySchema, listBeneficiariesQuery, lookupQuery, updateBeneficiarySchema,
} from './beneficiaries.schemas';
import * as beneficiaries from './beneficiaries.service';

export const beneficiariesRouter = Router();

beneficiariesRouter.get('/', requirePermission('beneficiaries.view'), async (req, res) => {
  res.json({ success: true, ...(await beneficiaries.list(listBeneficiariesQuery.parse(req.query))) });
});

// Avant /:id pour ne pas être interprété comme un identifiant
beneficiariesRouter.get('/lookup', requirePermission('beneficiaries.view'), async (req, res) => {
  const { q, limit } = lookupQuery.parse(req.query);
  res.json({ success: true, data: await beneficiaries.lookup(q, limit) });
});

beneficiariesRouter.get('/:id', requirePermission('beneficiaries.view'), async (req, res) => {
  res.json({ success: true, data: await beneficiaries.get(idParam.parse(req.params).id) });
});

beneficiariesRouter.post('/', requirePermission('beneficiaries.manage'), async (req, res) => {
  const data = await beneficiaries.create(createBeneficiarySchema.parse(req.body), currentUser(req), clientInfo(req));
  res.status(201).json({ success: true, data });
});

beneficiariesRouter.patch('/:id', requirePermission('beneficiaries.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json({ success: true, data: await beneficiaries.update(id, updateBeneficiarySchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

beneficiariesRouter.patch('/:id/status', requirePermission('beneficiaries.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status, reason } = statusBody.parse(req.body);
  res.json({ success: true, data: await beneficiaries.setStatus(id, status, reason, currentUser(req), clientInfo(req)) });
});

beneficiariesRouter.delete('/:id', requirePermission('beneficiaries.manage'), async (req, res) => {
  await beneficiaries.remove(idParam.parse(req.params).id, currentUser(req), clientInfo(req));
  res.json({ success: true, message: 'Bénéficiaire supprimé' });
});
