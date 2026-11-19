import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/AppError';
import { isProd } from '../config/env';

/** Route inconnue → 404 en français. */
export const notFound: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route introuvable : ${req.method} ${req.originalUrl}`));
};

/** Gestionnaire d'erreurs centralisé : réponses JSON homogènes, aucune fuite de détails internes. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ success: false, code: err.code, message: err.message, details: err.details });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION',
      message: 'Les données envoyées sont invalides',
      details: err.issues.map((i) => ({ champ: i.path.join('.'), message: i.message })),
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      res.status(409).json({ success: false, code: 'DOUBLON', message: 'Cette valeur existe déjà (doublon interdit)', details: err.meta });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ success: false, code: 'INTROUVABLE', message: 'Enregistrement introuvable' });
      return;
    }
    if (err.code === 'P2003') {
      res.status(409).json({ success: false, code: 'CONTRAINTE', message: 'Opération impossible : des données liées existent' });
      return;
    }
  }

  // Corps JSON mal formé
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, code: 'JSON_INVALIDE', message: 'Le corps de la requête est mal formé' });
    return;
  }

  console.error('[ERREUR NON GÉRÉE]', err);
  res.status(500).json({
    success: false,
    code: 'ERREUR_SERVEUR',
    message: 'Une erreur interne est survenue',
    ...(isProd ? {} : { debug: String(err?.message ?? err) }),
  });
};
