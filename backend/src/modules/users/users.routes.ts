import { Router } from 'express';
import { requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { clientInfo, currentUser } from '../../utils/request';
import { createUserSchema, idParam, listUsersQuery, statusSchema, updateUserSchema } from './users.schemas';
import * as users from './users.service';
import { accessSchema, getAccess, setAccess } from './users.access';

export const usersRouter = Router();

usersRouter.get('/', requirePermission('users.view'), async (req, res) => {
  res.json({ success: true, ...(await users.listUsers(listUsersQuery.parse(req.query))) });
});

usersRouter.get('/:id', requirePermission('users.view'), async (req, res) => {
  res.json({ success: true, data: await users.getUser(idParam.parse(req.params).id) });
});

usersRouter.post('/', requirePermission('users.manage'), async (req, res) => {
  const result = await users.createUser(createUserSchema.parse(req.body), currentUser(req), clientInfo(req));
  res.status(201).json({ success: true, data: result.user, temporaryPassword: result.temporaryPassword });
});

usersRouter.patch('/:id', requirePermission('users.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const body = updateUserSchema.parse(req.body);
  // Changer un rôle relève aussi de la gestion des rôles
  if (body.role && !currentUser(req).permissions.has('roles.manage')) {
    throw new AppError(403, "Vous n'avez pas le droit d'attribuer des rôles", 'ACCES_REFUSE', { permissionsManquantes: ['roles.manage'] });
  }
  res.json({ success: true, data: await users.updateUser(id, body, currentUser(req), clientInfo(req)) });
});

usersRouter.patch('/:id/status', requirePermission('users.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status, reason } = statusSchema.parse(req.body);
  res.json({ success: true, data: await users.setUserStatus(id, status, reason, currentUser(req), clientInfo(req)) });
});

usersRouter.post('/:id/reset-password', requirePermission('users.manage'), async (req, res) => {
  const { id } = idParam.parse(req.params);
  const result = await users.resetPassword(id, currentUser(req), clientInfo(req));
  res.json({ success: true, temporaryPassword: result.temporaryPassword });
});

/** Accès d'un utilisateur (droits par rapport à son rôle, budgets) : réservés au Super Administrateur. */
usersRouter.get('/:id/access', requirePermission('roles.manage'), async (req, res) => {
  res.json({ success: true, data: await getAccess(idParam.parse(req.params).id) });
});
usersRouter.put('/:id/access', requirePermission('roles.manage'), async (req, res) => {
  res.json({ success: true, data: await setAccess(idParam.parse(req.params).id, accessSchema.parse(req.body), currentUser(req), clientInfo(req)) });
});
