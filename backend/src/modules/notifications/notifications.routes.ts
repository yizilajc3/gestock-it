import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middlewares/authorize';
import { paginationSchema } from '../../utils/pagination';
import { currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';
import * as notifications from './notifications.service';

export const notificationsRouter = Router();

const listQuery = paginationSchema.extend({
  unread: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

notificationsRouter.get('/', requirePermission('notifications.view'), async (req, res) => {
  res.json({ success: true, ...(await notifications.listMine(currentUser(req).id, listQuery.parse(req.query))) });
});

notificationsRouter.post('/read-all', requirePermission('notifications.view'), async (req, res) => {
  res.json({ success: true, updated: await notifications.markAllRead(currentUser(req).id) });
});

notificationsRouter.patch('/:id/read', requirePermission('notifications.view'), async (req, res) => {
  await notifications.markRead(currentUser(req).id, idParam.parse(req.params).id);
  res.json({ success: true });
});
