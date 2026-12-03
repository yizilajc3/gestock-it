import { z } from 'zod';
import { paginationSchema, searchParam } from '../../utils/pagination';
import { optionalText, optionalUuid } from '../../utils/schemas';
import { budgetEnum, budgetParam } from '../../utils/budget';

const quantity = (label: string) =>
  z.coerce.number({ message: `${label} invalide` }).int(`${label} : nombre entier attendu`).min(0, `${label} ne peut pas être négatif`).max(10_000_000);

const nullableUuid = z
  .union([z.uuid('Identifiant invalide'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null));

const articleFields = {
  code: z
    .string()
    .trim()
    .toUpperCase()
    .max(30, 'Le code ne doit pas dépasser 30 caractères')
    .regex(/^([A-Z0-9][A-Z0-9_-]*)?$/, 'Le code ne peut contenir que des lettres, chiffres, tirets et soulignés')
    .optional()
    .transform((v) => (v ? v : undefined)),
  reference: optionalText(100, 'La référence'),
  designation: z.string().trim().min(1, 'La désignation est requise').max(200, 'La désignation ne doit pas dépasser 200 caractères'),
  description: optionalText(2000, 'La description'),
  categoryId: z.uuid('Catégorie requise'),
  brandId: nullableUuid,
  model: optionalText(100, 'Le modèle'),
  unitOfMeasureId: z.uuid('Unité de mesure requise'),
  nature: z.enum(['CONSOMMABLE', 'DURABLE']).optional(),
  /** Espace de l'article. À la création : celui de l'écran (sinon déduit de la nature) */
  budget: budgetEnum.optional(),
  minThreshold: quantity('Le seuil minimum'),
  /** Coût unitaire du stock initial (valorisation) */
  initialUnitCost: z.union([z.null(), z.literal(''), z.coerce.number({ message: 'Coût invalide' }).min(0, 'Le coût ne peut pas être négatif').max(1_000_000_000).multipleOf(0.01, 'Deux décimales maximum')])
    .optional().transform((v) => (v === '' ? null : v)),
  criticalThreshold: quantity('Le seuil critique'),
  defaultSupplierId: nullableUuid,
  storageLocationId: nullableUuid,
};

const thresholdsCoherent = (d: { minThreshold?: number; criticalThreshold?: number }) =>
  d.minThreshold === undefined || d.criticalThreshold === undefined || d.criticalThreshold <= d.minThreshold;
const thresholdMessage = { message: 'Le seuil critique doit être inférieur ou égal au seuil minimum', path: ['criticalThreshold'] };

export const createArticleSchema = z
  .object({ ...articleFields, initialStock: quantity('Le stock initial').default(0) })
  .refine(thresholdsCoherent, thresholdMessage);

/** Modification : le stock initial n'est PAS modifiable (correction = régularisation). */
export const updateArticleSchema = z
  .object({
    ...Object.fromEntries(Object.entries(articleFields).map(([k, v]) => [k, (v as z.ZodType).optional()])),
    initialStock: z.any().optional(),
  })
  .transform((d) => d as Partial<z.infer<z.ZodObject<typeof articleFields>>> & { initialStock?: unknown })
  .refine(thresholdsCoherent, thresholdMessage);

export const STOCK_STATES = ['RUPTURE', 'CRITIQUE', 'FAIBLE', 'NORMAL'] as const;
export type StockState = (typeof STOCK_STATES)[number];

export const listArticlesQuery = paginationSchema.extend({
  search: searchParam,
  categoryId: optionalUuid,
  brandId: optionalUuid,
  supplierId: optionalUuid,
  storageLocationId: optionalUuid,
  nature: z.enum(['CONSOMMABLE', 'DURABLE']).optional(),
  budget: budgetParam,
  status: z.enum(['ACTIF', 'INACTIF']).optional(),
  stockState: z.enum(STOCK_STATES).optional(),
  sort: z.enum(['code', 'designation', 'quantity', 'createdAt']).default('designation'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export const lookupQuery = z.object({
  q: z.string().trim().min(1, 'Saisissez au moins un caractère').max(100),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  budget: budgetParam,
});

export const summaryQuery = z.object({ budget: budgetParam });
