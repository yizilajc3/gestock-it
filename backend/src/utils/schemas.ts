import { z } from 'zod';

/** Paramètre de route :id (UUID). */
export const idParam = z.object({ id: z.uuid('Identifiant invalide') });

/** Corps d'une activation / désactivation. */
export const statusBody = z.object({
  status: z.enum(['ACTIF', 'INACTIF'], { message: 'Statut invalide' }),
  reason: z.string().trim().max(500).optional(),
});

/** Code métier : majuscules, chiffres, tiret et souligné (ex. DSI, S-RES). */
export const codeField = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'Le code est requis')
  .max(30, 'Le code ne doit pas dépasser 30 caractères')
  .regex(/^[A-Z0-9][A-Z0-9_-]*$/, 'Le code ne peut contenir que des lettres, chiffres, tirets et soulignés');

/** Texte facultatif : chaîne vide → null. */
export const optionalText = (max: number, label = 'Ce champ') =>
  z
    .string()
    .trim()
    .max(max, `${label} ne doit pas dépasser ${max} caractères`)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const optionalUuid = z
  .union([z.uuid('Identifiant invalide'), z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined));
