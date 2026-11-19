import { Router } from 'express';
import { prisma } from '../config/prisma';

export const healthRouter = Router();

/** Vérifie que l'API répond et que PostgreSQL est joignable. */
healthRouter.get('/', async (_req, res) => {
  let database: 'ok' | 'indisponible' = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'indisponible';
  }
  res.status(database === 'ok' ? 200 : 503).json({
    success: database === 'ok',
    application: 'GESTOCK IT',
    api: 'ok',
    database,
    horodatage: new Date().toISOString(),
  });
});
