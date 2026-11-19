import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam, statusBody } from '../../utils/schemas';
import type { OrgLevelKey } from './org.levels';
import { createOrgSchema, listOrgQuery, treeQuery, updateOrgSchema } from './org.schemas';
import * as org from './org.service';

/** Routeur CRUD d'un niveau : lecture = organization.view, écriture = organization.manage. */
function levelRouter(key: OrgLevelKey) {
  const r = Router();

  r.get('/', requirePermission('organization.view'), async (req, res) => {
    res.json({ success: true, ...(await org.list(key, listOrgQuery.parse(req.query))) });
  });

  r.get('/:id', requirePermission('organization.view'), async (req, res) => {
    res.json({ success: true, data: await org.get(key, idParam.parse(req.params).id) });
  });

  r.post('/', requirePermission('organization.manage'), async (req, res) => {
    const data = await org.create(key, createOrgSchema.parse(req.body), currentUser(req), clientInfo(req));
    res.status(201).json({ success: true, data });
  });

  r.patch('/:id', requirePermission('organization.manage'), async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json({ success: true, data: await org.update(key, id, updateOrgSchema.parse(req.body), currentUser(req), clientInfo(req)) });
  });

  r.patch('/:id/status', requirePermission('organization.manage'), async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { status, reason } = statusBody.parse(req.body);
    res.json({ success: true, data: await org.setStatus(key, id, status, reason, currentUser(req), clientInfo(req)) });
  });

  r.delete('/:id', requirePermission('organization.manage'), async (req, res) => {
    await org.remove(key, idParam.parse(req.params).id, currentUser(req), clientInfo(req));
    res.json({ success: true, message: 'Élément supprimé' });
  });

  return r;
}

export const departmentsRouter = levelRouter('department');
export const directionsRouter = levelRouter('direction');
export const unitsRouter = levelRouter('unit');
export const servicesRouter = levelRouter('service');

export const organizationRouter = Router();

/** Arborescence pour les listes déroulantes dépendantes (bénéficiaires, sorties, filtres). */
organizationRouter.get('/tree', async (req, res) => {
  const user = currentUser(req);
  if (!user.permissions.has('organization.view') && !user.permissions.has('beneficiaries.view')) {
    throw AppError.forbidden();
  }
  res.json({ success: true, data: await org.tree(treeQuery.parse(req.query).activeOnly) });
});
