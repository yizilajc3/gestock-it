import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { requireAnyPermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { BUDGETS } from '../../utils/budget';
import { clientInfo, currentUser } from '../../utils/request';
import { isImportKind, runImport, template, type ImportKind } from './imports.service';

const PERMISSION: Record<ImportKind, string> = { articles: 'articles.create', beneficiaries: 'beneficiaries.manage' };
const FILE_NAMES: Record<ImportKind, string> = { articles: 'modele-import-articles.xlsx', beneficiaries: 'modele-import-beneficiaires.xlsx' };

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

/** Type d'import connu et permission correspondante (création d'articles ou gestion des bénéficiaires). */
const kindAllowed: RequestHandler = (req, _res, next) => {
  const kind = req.params.kind;
  if (!isImportKind(kind)) throw AppError.notFound("Type d'import inconnu");
  if (!currentUser(req).permissions.has(PERMISSION[kind] as never)) throw AppError.forbidden();
  next();
};

export const importsRouter = Router();

importsRouter.get('/:kind/template', requireAnyPermission('articles.create', 'beneficiaries.manage'), kindAllowed, async (req, res) => {
  const kind = req.params.kind as ImportKind;
  const buffer = await template(kind);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${FILE_NAMES[kind]}"`);
  res.send(buffer);
});

/** ?simulation=1 : contrôle seul. Sans : import, refusé en bloc si une ligne est invalide. */
importsRouter.post('/:kind', requireAnyPermission('articles.create', 'beneficiaries.manage'), kindAllowed, (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      return next(AppError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (maximum 5 Mo)' : 'Téléversement invalide'));
    }
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  const kind = req.params.kind as ImportKind;
  if (!req.file || req.file.size === 0) throw AppError.badRequest('Aucun fichier reçu');
  const simulate = req.query.simulation === '1' || req.query.simulation === 'true';
  const b = req.query.budget;
  const budget = kind === 'articles' && typeof b === 'string' && (BUDGETS as readonly string[]).includes(b) ? (b as (typeof BUDGETS)[number]) : undefined;
  const data = await runImport(kind, req.file.buffer, simulate, currentUser(req), clientInfo(req), budget);
  res.status(data.created ? 201 : 200).json({ success: true, data });
});
