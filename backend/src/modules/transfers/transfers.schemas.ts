import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { localDateParam } from '../../utils/localDays';
import { budgetParam } from '../../utils/budget';

export const transferSchema = z
  .object({
    transferDate: z.coerce
      .date({ message: 'Date invalide' })
      .optional()
      .refine((d) => !d || d.getTime() <= Date.now() + 5 * 60_000, 'La date ne peut pas être dans le futur')
      .refine((d) => !d || d.getFullYear() >= 2000, 'Date trop ancienne'),
    budget: budgetParam,
    fromLocationId: z.uuid("Choisissez l'emplacement d'origine"),
    toLocationId: z.uuid("Choisissez l'emplacement de destination"),
    reason: optionalText(1000, 'Le motif'),
    observation: optionalText(2000, "L'observation"),
    lines: z
      .array(
        z.object({
          articleId: z.uuid('Article invalide'),
          quantity: z.coerce
            .number({ message: 'Quantité invalide' })
            .int('La quantité doit être un nombre entier')
            .positive('La quantité doit être supérieure à zéro')
            .max(1_000_000, 'Quantité trop élevée'),
          observation: optionalText(500, "L'observation de ligne"),
        }),
      )
      .min(1, 'Ajoutez au moins un article')
      .max(200, '200 lignes maximum par transfert')
      .refine((ls) => new Set(ls.map((l) => l.articleId)).size === ls.length, {
        message: 'Un même article ne peut apparaître qu’une seule fois dans le transfert : regroupez les quantités',
      }),
  })
  .refine((d) => d.fromLocationId !== d.toLocationId, {
    message: "L'emplacement de destination doit être différent de l'emplacement d'origine",
    path: ['toLocationId'],
  });

export const listTransfersQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  status: z.enum(['VALIDE', 'ANNULE']).optional(),
  from: localDateParam('début'),
  to: localDateParam('fin'),
  locationId: optionalUuid,
  articleId: optionalUuid,
  order: z.enum(['asc', 'desc']).default('desc'),
});
