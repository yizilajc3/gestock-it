import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env, isProd } from './config/env';
import { apiRouter } from './routes';
import { errorHandler, notFound } from './middlewares/errorHandler';

export function createApp() {
  const app = express();

  // Nécessaire pour récupérer l'IP réelle derrière un proxy (nginx / Docker) → journal d'audit
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());
  // Journal des requêtes (sauf la sonde de santé appelée toutes les 30 s par Docker)
  if (env.NODE_ENV !== 'test') app.use(morgan(isProd ? 'combined' : 'dev', { skip: (req) => req.originalUrl === '/api/health' }));

  // Limitation globale de débit (protection basique contre les abus)
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { success: false, code: 'TROP_DE_REQUETES', message: 'Trop de requêtes, veuillez réessayer plus tard' },
    }),
  );

  app.use('/api', apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
