import { Router } from 'express';
import type { MovementType } from '@prisma/client';
import type { PermissionCode } from '../../config/permissions';
import { requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import { adjustmentSchema, attachSchema, cancelSchema, entrySchema, exitSchema, listMovementsQuery } from './movements.schemas';
import * as movements from './movements.service';
import { renderVoucherPdf } from './voucher.pdf';
import { assertBudget } from '../access/access';

/**
 * Routeur d'un type de mouvement (entrées, sorties, régularisations) :
 *  GET  /            liste filtrée et paginée       movements.view
 *  GET  /:id         détail                         movements.view
 *  GET  /:id/pdf     bon PDF                        vouchers.view
 *  POST /            création (validée)             permission propre au type
 *  POST /:id/cancel  annulation justifiée           movements.cancel
 */
function movementRouter(type: MovementType, createPermission: PermissionCode, create: (body: unknown, req: Parameters<typeof currentUser>[0]) => Promise<unknown>) {
  const r = Router();

  r.get('/', requirePermission('movements.view'), async (req, res) => {
    res.json({ success: true, ...(await movements.listMovements({ ...listMovementsQuery.parse(req.query), type })) });
  });

  r.get('/:id', requirePermission('movements.view'), async (req, res) => {
    const m = await movements.getMovement(idParam.parse(req.params).id, type);
    assertBudget(currentUser(req), m.budget);
    res.json({ success: true, data: m });
  });

  r.get('/:id/pdf', requirePermission('vouchers.view'), async (req, res) => {
    const m = await movements.getMovement(idParam.parse(req.params).id, type);
    assertBudget(currentUser(req), m.budget);
    const pdf = await renderVoucherPdf(m);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${m.number}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf);
  });

  r.post('/', requirePermission(createPermission), async (req, res) => {
    res.status(201).json({ success: true, data: await create(req.body, req) });
  });

  r.post('/:id/attachments', requirePermission(createPermission), async (req, res) => {
    const { id } = idParam.parse(req.params);
    await movements.getMovement(id, type);
    res.json({ success: true, data: await movements.attachToMovement(id, attachSchema.parse(req.body).attachmentIds, currentUser(req), clientInfo(req)) });
  });

  r.post('/:id/cancel', requirePermission('movements.cancel'), async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { reason } = cancelSchema.parse(req.body);
    // Vérifie que l'identifiant correspond bien au type de la route
    await movements.getMovement(id, type);
    res.json({ success: true, data: await movements.cancelMovement(id, reason, currentUser(req), clientInfo(req)) });
  });

  return r;
}

export const entriesRouter = movementRouter('ENTREE', 'entries.create', (body, req) =>
  movements.createEntry(entrySchema.parse(body), currentUser(req), clientInfo(req)),
);
export const exitsRouter = movementRouter('SORTIE', 'exits.create', (body, req) =>
  movements.createExit(exitSchema.parse(body), currentUser(req), clientInfo(req)),
);
export const adjustmentsRouter = movementRouter('REGULARISATION', 'adjustments.create', (body, req) =>
  movements.createAdjustment(adjustmentSchema.parse(body), currentUser(req), clientInfo(req)),
);

/** Historique de tous les mouvements (tous types). */
export const movementsRouter = Router();
movementsRouter.get('/', requirePermission('movements.view'), async (req, res) => {
  res.json({ success: true, ...(await movements.listMovements(listMovementsQuery.parse(req.query))) });
});
movementsRouter.get('/:id', requirePermission('movements.view'), async (req, res) => {
  const m = await movements.getMovement(idParam.parse(req.params).id);
  assertBudget(currentUser(req), m.budget);
  res.json({ success: true, data: m });
});
movementsRouter.get('/:id/pdf', requirePermission('vouchers.view'), async (req, res) => {
  const m = await movements.getMovement(idParam.parse(req.params).id);
  assertBudget(currentUser(req), m.budget);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${m.number}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(await renderVoucherPdf(m));
});
