import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { clientInfo, currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import { assertBudget } from '../access/access';
import { cancelSchema } from '../movements/movements.schemas';
import { listTransfersQuery, transferSchema } from './transfers.schemas';
import * as transfers from './transfers.service';
import { renderTransferPdf } from './transfer.pdf';

/**
 * Transferts entre emplacements :
 *  GET  /            liste            movements.view
 *  GET  /:id         détail           movements.view
 *  GET  /:id/pdf     bon PDF          vouchers.view
 *  POST /            création         transfers.create
 *  POST /:id/cancel  annulation       movements.cancel
 */
export const transfersRouter = Router();

transfersRouter.get('/', requirePermission('movements.view'), async (req, res) => {
  res.json({ success: true, ...(await transfers.listTransfers(listTransfersQuery.parse(req.query))) });
});

transfersRouter.get('/:id', requirePermission('movements.view'), async (req, res) => {
  const t = await transfers.getTransfer(idParam.parse(req.params).id);
  assertBudget(currentUser(req), t.budget);
  res.json({ success: true, data: t });
});

transfersRouter.get('/:id/pdf', requirePermission('vouchers.view'), async (req, res) => {
  const t = await transfers.getTransfer(idParam.parse(req.params).id);
  assertBudget(currentUser(req), t.budget);
  const pdf = await renderTransferPdf(t);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${t.number}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

transfersRouter.post('/', requirePermission('transfers.create'), async (req, res) => {
  res.status(201).json({ success: true, data: await transfers.createTransfer(transferSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});

transfersRouter.post('/:id/cancel', requirePermission('movements.cancel'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = cancelSchema.parse(req.body);
  res.json({ success: true, data: await transfers.cancelTransfer(id, reason, currentUser(req), clientInfo(req)) });
});
