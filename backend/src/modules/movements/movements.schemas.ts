import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { localDateParam } from '../../utils/localDays';
import { budgetParam } from '../../utils/budget';
import { checkTarget, targetFields } from './targets';

const movementDate = z.coerce
  .date({ message: 'Date invalide' })
  .optional()
  .refine((d) => !d || d.getTime() <= Date.now() + 5 * 60_000, 'La date ne peut pas être dans le futur')
  .refine((d) => !d || d.getFullYear() >= 2000, 'Date trop ancienne');

/**
 * Reprise d'historique : bon d'avant la mise en service, saisi avec sa vraie date.
 * Il ne change pas le stock actuel (le stock de départ de l'article est recalculé).
 */
const historical = z.boolean({ message: 'Valeur invalide' }).default(false);
const historicalNeedsDate = (v: { historical: boolean; movementDate?: Date }, ctx: z.RefinementCtx) => {
  if (v.historical && !v.movementDate) ctx.addIssue({ code: 'custom', path: ['movementDate'], message: "La date réelle du mouvement est obligatoire pour une reprise d'historique" });
};

const lineBase = {
  articleId: z.uuid('Article invalide'),
  quantity: z.coerce
    .number({ message: 'Quantité invalide' })
    .int('La quantité doit être un nombre entier')
    .positive('La quantité doit être supérieure à zéro')
    .max(1_000_000, 'Quantité trop élevée'),
  observation: optionalText(500, "L'observation de ligne"),
  /** Emplacement de la ligne ; à défaut celui du bon, puis celui de l'article */
  locationId: optionalUuid,
};

/** Emplacement du bon (magasin de réception ou de sortie) : facultatif */
const locationId = optionalUuid;

/** Une même article ne peut figurer qu'une fois par bon. */
const uniqueArticles = (lines: { articleId: string }[]) => new Set(lines.map((l) => l.articleId)).size === lines.length;
const uniqueMessage = { message: 'Un même article ne peut apparaître qu’une seule fois dans le bon : regroupez les quantités' };

/** Budget du bon : facultatif (déduit des articles), contrôlé s'il est fourni */
const budget = budgetParam;

export const entrySchema = z.object({
  movementDate,
  historical,
  budget,
  supplierId: z.uuid('Choisissez le fournisseur'),
  locationId,
  /** Réception d'une commande fournisseur (contrôle des quantités restantes) */
  purchaseOrderId: optionalUuid,
  invoiceNumber: optionalText(100, 'Le numéro de facture'),
  observation: optionalText(2000, "L'observation"),
  attachmentIds: z.array(z.uuid()).max(10, '10 pièces justificatives maximum').default([]),
  lines: z
    .array(
      z.object({
        ...lineBase,
        unitPrice: z.coerce
          .number({ message: 'Prix unitaire invalide' })
          .min(0, 'Le prix unitaire ne peut pas être négatif')
          .max(1_000_000_000, 'Prix unitaire trop élevé')
          .multipleOf(0.01, 'Deux décimales maximum')
          .optional()
          .nullable(),
      }),
    )
    .min(1, 'Ajoutez au moins un article')
    .max(200, '200 lignes maximum par bon')
    .refine(uniqueArticles, uniqueMessage),
}).superRefine((v, ctx) => {
  historicalNeedsDate(v, ctx);
  if (v.historical && v.purchaseOrderId) ctx.addIssue({ code: 'custom', path: ['purchaseOrderId'], message: "Une reprise d'historique ne peut pas réceptionner une commande" });
});

/** Identification facultative d'une unité d'équipement durable (complétable plus tard). */
export const equipmentIdSchema = z.object({
  serialNumber: optionalText(100, 'Le numéro de série'),
  inventoryNumber: optionalText(50, "Le numéro d'inventaire"),
});

export const exitSchema = z
  .object({
    movementDate,
    historical,
    budget,
    ...targetFields,
    locationId,
    reason: z.string().trim().min(3, 'Le motif de sortie est requis').max(500),
    observation: optionalText(2000, "L'observation"),
    /** Décharge signée, demande, bon de commande… */
    attachmentIds: z.array(z.uuid()).max(10, '10 pièces justificatives maximum').default([]),
    lines: z
      .array(z.object({ ...lineBase, equipment: z.array(equipmentIdSchema).max(500).default([]) }))
      .min(1, 'Ajoutez au moins un article')
      .max(200, '200 lignes maximum par bon')
      .refine(uniqueArticles, uniqueMessage)
      .refine((ls) => ls.every((l) => l.equipment.length <= l.quantity), { message: "Plus d'identifiants d'équipement que d'unités sorties" }),
  })
  .superRefine((v, ctx) => {
    checkTarget(v, ctx);
    historicalNeedsDate(v, ctx);
  });

export const adjustmentSchema = z.object({
  movementDate,
  budget,
  reason: z.string().trim().min(10, 'La justification doit comporter au moins 10 caractères').max(1000),
  observation: optionalText(2000, "L'observation"),
  locationId,
  attachmentIds: z.array(z.uuid()).max(10).default([]),
  lines: z
    .array(z.object({ ...lineBase, direction: z.enum(['ENTRANT', 'SORTANT'], { message: 'Sens invalide' }) }))
    .min(1, 'Ajoutez au moins un article')
    .max(200)
    .refine(uniqueArticles, uniqueMessage),
});

export const cancelSchema = z.object({
  reason: z.string().trim().min(10, "Le motif d'annulation doit comporter au moins 10 caractères").max(1000),
});

export const listMovementsQuery = paginationSchema.extend({
  search: searchParam,
  budget: budgetParam,
  type: z.enum(['ENTREE', 'SORTIE', 'REGULARISATION']).optional(),
  status: z.enum(['VALIDE', 'ANNULE']).optional(),
  /** Journées locales de l'organisation, bornes incluses */
  from: localDateParam('début'),
  to: localDateParam('fin'),
  supplierId: optionalUuid,
  beneficiaryId: optionalUuid,
  articleId: optionalUuid,
  locationId: optionalUuid,
  departmentId: optionalUuid,
  serviceId: optionalUuid,
  createdById: optionalUuid,
  order: z.enum(['asc', 'desc']).default('desc'),
});

/** Pièces ajoutées après coup à un bon validé (ex. décharge signée par le bénéficiaire). */
export const attachSchema = z.object({ attachmentIds: z.array(z.uuid()).min(1, 'Ajoutez au moins une pièce').max(10) });
