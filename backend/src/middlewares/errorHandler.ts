import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/AppError';
import { isProd } from '../config/env';

const DB_RULE_PATTERN = /GESTOCK\[([A-Z_]+)\]\s*([^\n"`]+)/;

/**
 * Extrait une règle métier levée par la base (triggers de la migration
 * "integrite_stock_et_audit"), quel que soit le type d'erreur Prisma qui l'enveloppe.
 */
export function parseDatabaseRule(err: unknown): { code: string; message: string } | null {
  const text = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const match = DB_RULE_PATTERN.exec(text);
  return match ? { code: match[1], message: match[2].trim() } : null;
}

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

  // Règle métier levée par un trigger MariaDB : GESTOCK[CODE] message
  const dbRule = parseDatabaseRule(err);
  if (dbRule) {
    res.status(409).json({ success: false, code: dbRule.code, message: dbRule.message });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const designation = JSON.stringify(err.meta ?? {}).includes('designation');
      const message = designation ? 'Un article porte déjà cette désignation dans ce budget' : 'Cette valeur existe déjà (doublon interdit)';
      res.status(409).json({ success: false, code: 'DOUBLON', message, details: err.meta });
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

  // Corps JSON mal formé ou trop volumineux
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, code: 'JSON_INVALIDE', message: 'Le corps de la requête est mal formé' });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ success: false, code: 'REQUETE_TROP_VOLUMINEUSE', message: 'Les données envoyées sont trop volumineuses' });
    return;
  }
  // Autres erreurs client signalées par les intergiciels (encodage, type de contenu...)
  if (typeof err?.status === 'number' && err.status >= 400 && err.status < 500 && err.expose) {
    res.status(err.status).json({ success: false, code: 'REQUETE_INVALIDE', message: 'Requête invalide' });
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
