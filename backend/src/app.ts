import { existsSync } from 'node:fs';
import path from 'node:path';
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

  // Même politique de sécurité (CSP) que le nginx de production : l'API peut aussi servir l'interface
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'self'", 'blob:'],
          frameSrc: ["'self'", 'blob:'],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          // Pas de passage forcé en HTTPS : l'application peut être servie en HTTP sur le réseau local
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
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

  // Interface compilée (frontend/dist) servie par l'API : un seul serveur, une seule adresse.
  // En développement, Vite sert l'interface sur le port 5173 et ce bloc reste inactif.
  const web = path.resolve(process.cwd(), env.FRONTEND_DIST);
  if (env.NODE_ENV !== 'test' && existsSync(path.join(web, 'index.html'))) {
    app.use('/assets', express.static(path.join(web, 'assets'), { immutable: true, maxAge: '1y' }), (_req, res) => {
      res.status(404).end();
    });
    app.use(express.static(web, { index: false, maxAge: '1h' }));
    // Application monopage : toute autre page renvoie index.html (le routeur React prend le relais)
    app.get(/^\/(?!api(\/|$)).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(web, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
