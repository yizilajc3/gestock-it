import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAnyPermission, requirePermission } from '../../middlewares/authorize';
import { AppError } from '../../utils/AppError';
import { currentUser } from '../../utils/request';
import { idParam } from '../../utils/schemas';

export const UPLOAD_ROOT = path.resolve(process.cwd(), env.UPLOAD_DIR);

/**
 * Types autorisés, vérifiés par la SIGNATURE du fichier (octets magiques) et non
 * par l'extension ou le type annoncé par le navigateur, faciles à falsifier.
 */
const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_MAX_SIZE_MB * 1024 * 1024, files: 1 },
});

/** Nom d'origine nettoyé (affichage uniquement ; jamais utilisé comme chemin). */
function cleanName(name: string) {
  return name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200) || 'document';
}

export const attachmentsRouter = Router();

/** Téléversement d'une pièce justificative (facture, bon de livraison...), rattachée ensuite à un bon. */
attachmentsRouter.post('/', requireAnyPermission('entries.create', 'exits.create', 'adjustments.create'), (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      return next(
        err.code === 'LIMIT_FILE_SIZE'
          ? AppError.badRequest(`Fichier trop volumineux (maximum ${env.UPLOAD_MAX_SIZE_MB} Mo)`)
          : AppError.badRequest('Téléversement invalide'),
      );
    }
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  const file = req.file;
  if (!file || file.size === 0) throw AppError.badRequest('Aucun fichier reçu');
  const kind = SIGNATURES.find((s) => s.test(file.buffer));
  if (!kind) throw AppError.badRequest('Format non autorisé : seuls les fichiers PDF, PNG et JPEG sont acceptés');

  const now = new Date();
  const relative = path.posix.join(String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), `${randomUUID()}.${kind.ext}`);
  const absolute = path.join(UPLOAD_ROOT, relative);
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, file.buffer, { flag: 'wx' });

  const attachment = await prisma.attachment.create({
    data: {
      originalName: cleanName(file.originalname),
      storedName: relative,
      mimeType: kind.mime,
      sizeBytes: file.size,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      uploadedById: currentUser(req).id,
    },
    select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true },
  });
  res.status(201).json({ success: true, data: attachment });
});

/** Téléchargement (contrôle d'accès ; le chemin vient de la base, jamais de la requête). */
attachmentsRouter.get('/:id', requirePermission('movements.view'), async (req, res) => {
  const a = await prisma.attachment.findUnique({ where: { id: idParam.parse(req.params).id } });
  if (!a) throw AppError.notFound('Pièce justificative introuvable');
  const absolute = path.resolve(UPLOAD_ROOT, a.storedName);
  if (!absolute.startsWith(UPLOAD_ROOT + path.sep)) throw AppError.notFound('Pièce justificative introuvable');
  res.setHeader('Content-Type', a.mimeType);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(a.originalName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(absolute, (err) => {
    if (err && !res.headersSent) res.status(404).json({ success: false, code: 'INTROUVABLE', message: 'Fichier introuvable sur le serveur' });
  });
});
