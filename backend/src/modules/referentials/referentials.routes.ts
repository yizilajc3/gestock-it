import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam, statusBody } from '../../utils/schemas';
import { REFERENTIALS, type ReferentialKey } from './referentials.config';
import * as ref from './referentials.service';
import { setDefaultLocation } from '../stock/locations';

const listQuery = paginationSchema.extend({
  search: searchParam,
  status: z.enum(['ACTIF', 'INACTIF']).optional(),
  sort: z.string().max(30).optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
});

/** Routeur CRUD d'un référentiel : lecture = referentials.view, écriture = permission propre au référentiel. */
function referentialRouter(key: ReferentialKey) {
  const manage = REFERENTIALS[key].managePermission;
  const r = Router();

  r.get('/', requirePermission('referentials.view'), async (req, res) => {
    res.json({ success: true, ...(await ref.list(key, listQuery.parse(req.query))) });
  });
  r.get('/:id', requirePermission('referentials.view'), async (req, res) => {
    res.json({ success: true, data: await ref.get(key, idParam.parse(req.params).id) });
  });
  r.post('/', requirePermission(manage), async (req, res) => {
    res.status(201).json({ success: true, data: await ref.create(key, req.body, currentUser(req), clientInfo(req)) });
  });
  r.patch('/:id', requirePermission(manage), async (req, res) => {
    res.json({ success: true, data: await ref.update(key, idParam.parse(req.params).id, req.body, currentUser(req), clientInfo(req)) });
  });
  r.patch('/:id/status', requirePermission(manage), async (req, res) => {
    const { status, reason } = statusBody.parse(req.body);
    res.json({ success: true, data: await ref.setStatus(key, idParam.parse(req.params).id, status, reason, currentUser(req), clientInfo(req)) });
  });
  if (key === 'storageLocation') {
    /** Emplacement par défaut (un seul) : reçoit le stock des articles sans emplacement attitré */
    r.post('/:id/default', requirePermission(manage), async (req, res) => {
      res.json({ success: true, data: await setDefaultLocation(idParam.parse(req.params).id, currentUser(req), clientInfo(req)) });
    });
  }
  r.delete('/:id', requirePermission(manage), async (req, res) => {
    await ref.remove(key, idParam.parse(req.params).id, currentUser(req), clientInfo(req));
    res.json({ success: true, message: 'Élément supprimé' });
  });
  return r;
}

export const referentialRouters = Object.fromEntries(
  (Object.keys(REFERENTIALS) as ReferentialKey[]).map((k) => [REFERENTIALS[k].path, referentialRouter(k)]),
) as Record<string, Router>;

/** GET /api/referentials/options : référentiels actifs pour les formulaires. */
export const referentialOptionsRouter = Router();
referentialOptionsRouter.get('/options', async (req, res) => {
  const user = currentUser(req);
  // Formulaires de gestion, et filtres des situations (consultation du stock)
  if (!(['referentials.view', 'articles.view', 'stock.view'] as const).some((p) => user.permissions.has(p))) throw AppError.forbidden();
  res.json({ success: true, data: await ref.options() });
});
