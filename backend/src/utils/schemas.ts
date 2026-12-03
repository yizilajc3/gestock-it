import { z } from 'zod';

/** Paramètre de route :id (UUID). */
export const idParam = z.object({ id: z.uuid('Identifiant invalide') });

/** Corps d'une activation / désactivation. */
export const statusBody = z.object({
  status: z.enum(['ACTIF', 'INACTIF'], { message: 'Statut invalide' }),
  reason: z.string().trim().max(500).optional(),
});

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
