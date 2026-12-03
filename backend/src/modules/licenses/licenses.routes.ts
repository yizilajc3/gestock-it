import { Router } from 'express';
import { assertBudget } from '../access/access';
import { requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam, statusBody } from '../../utils/schemas';
import {
  assignLicense, assignSchema, createLicense, createLicenseSchema, getLicense, listLicenses, listLicensesQuery,
  releaseAssignment, releaseSchema, revealKey, setLicenseStatus, updateLicense, updateLicenseSchema,
} from './licenses.service';

/**
 * Licences d'applications.
 *  GET    /                         registre (filtres, échéances)        licenses.view
 *  GET    /:id                      fiche et attributions                 licenses.view
 *  POST   /:id/key                  clé en clair (consultation tracée)    licenses.keys
 *  POST   /                         création                              licenses.manage
 *  PATCH  /:id                      modification / renouvellement         licenses.manage
 *  PATCH  /:id/status               activation / désactivation            licenses.manage
 *  POST   /:id/assignments          attribution                           licenses.manage
 *  POST   /assignments/:id/release  libération                            licenses.manage
 */
export const licensesRouter = Router();

licensesRouter.get('/', requirePermission('licenses.view'), async (req, res) => {
  res.json({ success: true, ...(await listLicenses(listLicensesQuery.parse(req.query))) });
});

licensesRouter.get('/:id', requirePermission('licenses.view'), async (req, res) => {
  const data = await getLicense(idParam.parse(req.params).id);
  assertBudget(currentUser(req), data.budget);
  res.json({ success: true, data });
});

licensesRouter.post('/:id/key', requirePermission('licenses.keys'), async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, data: await revealKey(idParam.parse(req.params).id, currentUser(req), clientInfo(req)) });
});

licensesRouter.post('/', requirePermission('licenses.manage'), async (req, res) => {
  res.status(201).json({ success: true, data: await createLicense(createLicenseSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

licensesRouter.patch('/:id', requirePermission('licenses.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.json({ success: true, data: await updateLicense(id, updateLicenseSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

licensesRouter.patch('/:id/status', requirePermission('licenses.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status, reason } = statusBody.parse(req.body);
  res.json({ success: true, data: await setLicenseStatus(id, status, reason, currentUser(req), clientInfo(req)) });
});

licensesRouter.post('/:id/assignments', requirePermission('licenses.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  res.status(201).json({ success: true, data: await assignLicense(id, assignSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

licensesRouter.post('/assignments/:id/release', requirePermission('licenses.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = releaseSchema.parse(req.body);
  res.json({ success: true, data: await releaseAssignment(id, reason, currentUser(req), clientInfo(req)) });
});
