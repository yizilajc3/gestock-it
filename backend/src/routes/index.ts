import { Router } from 'express';
import { healthRouter } from './health.routes';

/**
 * Routeur principal de l'API (/api).
 * Chaque module métier (auth, organisation, articles, mouvements...) y sera monté
 * au fil des phases.
 */
export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
